/**
 * Production MCP security runtime.
 *
 * Wires the Universal Agent Bridge and enterprise security modules into the
 * MCP tool dispatch path:
 * - IdentityProvider with an injected cryptographic token verifier
 * - RBACModule for tool permissions
 * - PolicyIsolation and EnterprisePolicyEngine for scoped policy checks
 * - AuditLogger with a durable append-only sink (fail-closed before dispatch)
 * - ToolRegistry + MCPIntegration with an ApprovalManager-backed gate
 * - Telemetry and RiskScoringEngine for runtime observability
 */
import { randomUUID } from "node:crypto";
import type { ApprovalClass } from "../security/approval-types.js";
import type { ApprovalManager } from "../security/approval-manager.js";
import { AuditLogger, type AuditEvent } from "../audit/audit-logger.js";
import {
  IdentityProvider,
  type IdentityProtocol,
  type IdentityTokenVerifier,
} from "../identity/identity-provider.js";
import { RBACModule } from "../security/rbac-module.js";
import {
  EnterprisePolicyEngine,
  type ProjectPhase,
  type UserRole,
} from "../security/enterprise-policy.js";
import { PolicyIsolation } from "../policy/policy-isolation.js";
import { RiskScoringEngine } from "../risk/risk-scoring-engine.js";
import { Telemetry, type Span } from "../monitoring/telemetry.js";
import {
  MCPIntegration,
  initializeToolRegistry,
  type MCPApprovalAuthorizationProof,
  type ToolRegistry,
} from "../tool-registry.js";
import type { OperationType } from "../security/policy-types.js";
import {
  createApprovalAuthorizationGate,
  createFileAuditSink,
  createHmacJwtVerifier,
} from "./runtime-adapters.js";
import { canonicalToolName } from "./opencode-integration.js";

export const READ_ONLY_MCP_TOOLS = [
  "miz.get_task",
  "miz.list_tasks",
  "miz.list_approvals",
  "miz.probe_isolation",
  "miz.queue.list",
  "miz.queue.lock_status",
  "miz.dsh.status",
  "miz.dsh.get_result",
  "miz.git.status",
  "miz.git.diff",
  "miz.git.log",
  "miz.git.branch",
] as const;

export interface RuntimeToolContext {
  identityToken?: string;
  tenantId?: string;
  projectId?: string;
  userRole?: UserRole;
  projectPhase?: ProjectPhase;
  workingDirectory?: string;
  agent?: "opencode" | "codex" | "claude";
  taskId?: string;
  agentSessionId?: string;
  correlationId?: string;
  target?: string;
}

export interface RuntimeToolRequest {
  name: string;
  args: Record<string, unknown>;
  context?: RuntimeToolContext;
  dispatch: () => Promise<{ ok: boolean; data?: unknown; error?: string }>;
}

export interface SecureToolResult {
  ok: boolean;
  data?: unknown;
  error?: string;
  decision: "ALLOW" | "DENY";
  auditEventId?: string;
}

export interface BrokeredInvocationContext extends RuntimeToolContext {
  agent: "opencode" | "codex" | "claude";
  workingDirectory: string;
}

export interface ProductionRuntimeIdentityOptions {
  providerId: string;
  issuer: string;
  name?: string;
  protocol?: IdentityProtocol;
  clientId?: string;
  verifier?: IdentityTokenVerifier;
  secret?: string;
}

export interface ProductionMcpSecurityRuntimeOptions {
  auditLogPath: string;
  identity?: ProductionRuntimeIdentityOptions;
  requireIdentityToken?: boolean;
  localPrincipalId?: string;
  approvalManager?: ApprovalManager;
  policyVersion?: string;
  rbac?: RBACModule;
  enterprisePolicy?: EnterprisePolicyEngine;
  policyIsolation?: PolicyIsolation;
  telemetry?: Telemetry;
  riskScoring?: RiskScoringEngine;
  toolRegistry?: ToolRegistry;
}

/** Default RBAC roles. The local stdio principal receives the admin role. */
export function createDefaultRbac(localPrincipalId = "local-user"): RBACModule {
  const rbac = new RBACModule();
  rbac.defineRole({
    id: "miz-admin",
    name: "MIZ Administrator",
    permissions: new Set(["miz.*", "uab.*"]),
    isServiceAccount: false,
  });
  rbac.defineRole({
    id: "miz-viewer",
    name: "MIZ Read-only Viewer",
    permissions: new Set(READ_ONLY_MCP_TOOLS),
    isServiceAccount: false,
  });
  if (localPrincipalId.trim()) {
    rbac.assignRole({
      subjectId: localPrincipalId,
      roleId: "miz-admin",
      grantedBy: "miz-runtime-bootstrap",
      grantedAt: new Date().toISOString(),
      revoked: false,
    });
  }
  return rbac;
}

function pickArgString(args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key];
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}

function enterpriseOperationFor(toolName: string, args: Record<string, unknown>): OperationType | undefined {
  switch (toolName) {
    case "miz.git.request_commit":
      return "git.commit";
    case "miz.git.request_push":
      return "git.push";
    case "miz.git.request_merge":
      return "git.merge";
    case "miz.git.execute": {
      const operation = args.operation;
      if (operation === "commit") return "git.commit";
      if (operation === "push") return "git.push";
      if (operation === "merge") return "git.merge";
      return undefined;
    }
    default:
      return undefined;
  }
}

function toolSensitivity(toolName: string): number {
  if (toolName === "miz.git.execute" || toolName === "miz.decide_approval") return 90;
  if (toolName.startsWith("miz.dsh.") || toolName.startsWith("miz.git.request_")) return 80;
  if (toolName.startsWith("miz.queue.")) return 50;
  if (toolName.startsWith("miz.git.")) return 30;
  return 20;
}

function permissionMatchesGrant(granted: string, required: string): boolean {
  if (granted === "*" || granted === required) return true;
  return granted.endsWith(".*") && required.startsWith(granted.slice(0, -1));
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/**
 * Extract MCP runtime context from optional request metadata (`_meta.miz`)
 * and tool arguments. Missing fields stay undefined so callers can apply
 * fail-closed policy checks where a context is required.
 */
export function extractMcpRuntimeContext(
  params: unknown,
  args: Record<string, unknown>,
): RuntimeToolContext {
  const requestParams = asRecord(params);
  const meta = asRecord(requestParams?._meta);
  const mizMeta = asRecord(meta?.miz) ?? meta;
  const pick = (key: string): string | undefined => {
    const value = mizMeta?.[key];
    return typeof value === "string" && value.trim().length > 0 ? value : undefined;
  };
  const argsProjectId = pickArgString(args, "projectId");
  const argsCwd = pickArgString(args, "cwd");
  const argsTaskId = pickArgString(args, "taskId");
  const argsSessionId = pickArgString(args, "sessionId");
  return {
    identityToken: pick("identityToken") ?? pick("token"),
    tenantId: pick("tenantId"),
    projectId: pick("projectId") ?? argsProjectId,
    userRole: pick("userRole") as UserRole | undefined,
    projectPhase: pick("projectPhase") as ProjectPhase | undefined,
    workingDirectory: pick("workingDirectory") ?? argsCwd ?? process.cwd(),
    agent: (pick("agent") as RuntimeToolContext["agent"]) ?? "opencode",
    taskId: pick("taskId") ?? argsTaskId,
    agentSessionId: pick("agentSessionId") ?? argsSessionId,
    correlationId: pick("correlationId"),
    target: pick("target"),
  };
}

export class McpSecurityRuntime {
  readonly auditLogger: AuditLogger;
  readonly identityProvider: IdentityProvider;
  readonly rbac: RBACModule;
  readonly enterprisePolicy?: EnterprisePolicyEngine;
  readonly policyIsolation?: PolicyIsolation;
  readonly telemetry: Telemetry;
  readonly riskScoring: RiskScoringEngine;
  readonly toolRegistry: ToolRegistry;
  readonly mcpIntegration: MCPIntegration;

  private readonly providerId?: string;
  private readonly requireIdentityToken: boolean;
  private readonly localPrincipalId: string;

  constructor(options: ProductionMcpSecurityRuntimeOptions) {
    this.requireIdentityToken = options.requireIdentityToken === true;
    this.localPrincipalId = options.localPrincipalId?.trim() || "local-user";
    this.auditLogger = new AuditLogger({
      retention: { framework: "NONE", retentionDays: 365 },
      siemExporter: createFileAuditSink(options.auditLogPath),
      maxEvents: 50_000,
    });

    const verifier =
      options.identity?.verifier ??
      (options.identity?.secret ? createHmacJwtVerifier(options.identity.secret) : undefined);
    this.identityProvider = new IdentityProvider(verifier);
    if (options.identity) {
      this.providerId = options.identity.providerId;
      this.identityProvider.registerProvider({
        id: options.identity.providerId,
        name: options.identity.name ?? "MIZ Identity",
        protocol: options.identity.protocol ?? "oidc",
        issuer: options.identity.issuer,
        ...(options.identity.clientId ? { clientId: options.identity.clientId } : {}),
        enabled: true,
      });
    }

    this.rbac = options.rbac ?? createDefaultRbac(this.localPrincipalId);
    this.enterprisePolicy = options.enterprisePolicy;
    this.policyIsolation = options.policyIsolation;
    this.telemetry = options.telemetry ?? new Telemetry();
    this.riskScoring = options.riskScoring ?? new RiskScoringEngine();
    this.toolRegistry = options.toolRegistry ?? initializeToolRegistry();
    const gate = options.approvalManager
      ? createApprovalAuthorizationGate(options.approvalManager, options.policyVersion)
      : undefined;
    this.mcpIntegration = new MCPIntegration(this.toolRegistry, gate);
  }

  private hasPermission(subjectId: string, requiredPermission: string): boolean {
    const effective = this.rbac.getEffectivePermissions(subjectId);
    for (const granted of effective) {
      if (permissionMatchesGrant(granted, requiredPermission)) return true;
    }
    return false;
  }

  private async authenticate(
    context: RuntimeToolContext,
  ): Promise<
    | { ok: true; subjectId: string; sessionId?: string; reason: string }
    | { ok: false; reason: string }
  > {
    const token = context.identityToken?.trim();
    if (token) {
      if (!this.providerId) {
        return { ok: false, reason: "No identity provider is configured for token verification" };
      }
      const validation = this.identityProvider.validateToken(this.providerId, token);
      if (!validation.valid || !validation.subject) {
        return { ok: false, reason: `Identity verification failed: ${validation.error ?? "invalid token"}` };
      }
      try {
        const session = this.identityProvider.createSession(
          validation.subject,
          this.providerId,
          60_000,
          token,
        );
        if (!this.identityProvider.validateSession(session.sessionId)) {
          return { ok: false, reason: "Identity session is invalid or expired" };
        }
        return {
          ok: true,
          subjectId: session.subjectId,
          sessionId: session.sessionId,
          reason: "Verified token identity",
        };
      } catch (error) {
        return {
          ok: false,
          reason: `Identity session failed: ${error instanceof Error ? error.message : "unknown error"}`,
        };
      }
    }
    if (this.requireIdentityToken) {
      return { ok: false, reason: "An identity token is required for this MCP runtime" };
    }
    return { ok: true, subjectId: this.localPrincipalId, reason: "Local stdio principal" };
  }

  private auditTarget(args: Record<string, unknown>, context: RuntimeToolContext): string {
    return (
      pickArgString(args, "projectId") ??
      context.projectId ??
      context.workingDirectory ??
      "mcp"
    );
  }

  private async recordAudit(
    event: Omit<AuditEvent, "id" | "timestamp">,
  ): Promise<{ ok: boolean; event?: AuditEvent }> {
    const failuresBefore = this.auditLogger.getSiemExportFailures();
    try {
      const recorded = this.auditLogger.log(event);
      await this.auditLogger.flushExports();
      return {
        ok: this.auditLogger.getSiemExportFailures() === failuresBefore,
        event: recorded,
      };
    } catch {
      return { ok: false };
    }
  }

  private async denyTool(
    toolName: string,
    args: Record<string, unknown>,
    context: RuntimeToolContext,
    subjectId: string | undefined,
    reason: string,
    span: Span,
    correlationId: string,
  ): Promise<SecureToolResult> {
    const audit = await this.recordAudit({
      operation: `mcp.${toolName}`,
      target: this.auditTarget(args, context),
      decision: "DENY",
      reason,
      severity: "warning",
      subjectId,
      metadata: {
        correlationId,
        tool: toolName,
        agent: context.agent,
      },
    });
    this.telemetry.recordMetric("mcp.tool.denied", 1, "count", { tool: toolName });
    this.telemetry.endSpan(span, "error");
    return {
      ok: false,
      error: reason,
      decision: "DENY",
      auditEventId: audit.event?.id,
    };
  }

  private isolationTarget(args: Record<string, unknown>, context: RuntimeToolContext): string {
    return (
      pickArgString(args, "target") ??
      pickArgString(args, "cwd") ??
      pickArgString(args, "workingDirectory") ??
      pickArgString(args, "command") ??
      context.target ??
      context.workingDirectory ??
      process.cwd()
    );
  }

  private checkIsolation(
    toolName: string,
    args: Record<string, unknown>,
    context: RuntimeToolContext,
  ): { allowed: boolean; reason: string } {
    if (!this.policyIsolation || this.policyIsolation.listProjects().length === 0) {
      return { allowed: true, reason: "" };
    }
    const projectId = context.projectId ?? pickArgString(args, "projectId");
    if (!projectId) {
      return { allowed: false, reason: "Project context is required by policy isolation" };
    }
    const check = this.policyIsolation.checkOperation(
      projectId,
      toolName,
      this.isolationTarget(args, context),
    );
    return { allowed: check.allowed, reason: check.allowed ? "Policy isolation allowed" : `Policy isolation denied: ${check.reason}` };
  }

  private checkEnterprisePolicy(
    toolName: string,
    args: Record<string, unknown>,
    context: RuntimeToolContext,
  ): { allowed: boolean; reason: string } {
    if (!this.enterprisePolicy) return { allowed: true, reason: "" };
    const operation = enterpriseOperationFor(toolName, args);
    if (!operation) return { allowed: true, reason: "" };
    if (!context.tenantId) {
      return { allowed: false, reason: "Tenant context is required for enterprise policy evaluation" };
    }
    const projectId = context.projectId ?? pickArgString(args, "projectId");
    if (!projectId) {
      return { allowed: false, reason: "Project context is required for enterprise policy evaluation" };
    }
    const workingDirectory =
      pickArgString(args, "cwd") ?? context.workingDirectory ?? process.cwd();
    const evaluation = this.enterprisePolicy.evaluate(
      context.tenantId,
      operation,
      workingDirectory,
      workingDirectory,
      context.agent ?? "opencode",
      {
        projectId,
        ...(context.userRole ? { userRole: context.userRole } : {}),
        ...(context.projectPhase ? { projectPhase: context.projectPhase } : {}),
      },
    );
    return {
      allowed: evaluation.decision === "ALLOW",
      reason:
        evaluation.decision === "ALLOW"
          ? "Enterprise policy allowed"
          : `Enterprise policy denied (${evaluation.ruleId ?? "unknown"}): ${evaluation.reason}`,
    };
  }

  /** Authorize and dispatch one MCP tool call with durable audit and telemetry. */
  async runToolCall(request: RuntimeToolRequest): Promise<SecureToolResult> {
    const toolName = canonicalToolName(request.name);
    const context = request.context ?? {};
    const correlationId = context.correlationId ?? randomUUID();
    const span = this.telemetry.startSpan(`mcp.tool ${toolName}`, undefined, {
      tool: toolName,
      correlationId,
    });
    const started = Date.now();

    try {
      const authentication = await this.authenticate(context);
      if (!authentication.ok) {
        return await this.denyTool(
          toolName,
          request.args,
          context,
          undefined,
          authentication.reason,
          span,
          correlationId,
        );
      }
      const subjectId = authentication.subjectId;

      if (!this.hasPermission(subjectId, toolName)) {
        return await this.denyTool(
          toolName,
          request.args,
          context,
          subjectId,
          `RBAC denied: subject ${subjectId} is not allowed to call ${toolName}`,
          span,
          correlationId,
        );
      }

      const isolation = this.checkIsolation(toolName, request.args, context);
      if (!isolation.allowed) {
        return await this.denyTool(toolName, request.args, context, subjectId, isolation.reason, span, correlationId);
      }

      const enterprise = this.checkEnterprisePolicy(toolName, request.args, context);
      if (!enterprise.allowed) {
        return await this.denyTool(toolName, request.args, context, subjectId, enterprise.reason, span, correlationId);
      }

      // Durable authorization audit must succeed before any side effect runs.
      const authorizationAudit = await this.recordAudit({
        operation: `mcp.${toolName}`,
        target: this.auditTarget(request.args, context),
        decision: "ALLOW",
        reason: `${authentication.reason}; authorized`,
        severity: "info",
        subjectId,
        metadata: {
          correlationId,
          tool: toolName,
          agent: context.agent,
          sessionId: authentication.sessionId,
        },
      });
      if (!authorizationAudit.ok) {
        this.telemetry.endSpan(span, "error");
        return {
          ok: false,
          error: "Durable audit write failed; the MCP operation was not executed",
          decision: "DENY",
        };
      }

      let result: { ok: boolean; data?: unknown; error?: string };
      try {
        result = await request.dispatch();
      } catch (error) {
        result = { ok: false, error: error instanceof Error ? error.message : String(error) };
      }

      const durationMs = Date.now() - started;
      const assessment = this.riskScoring.assess({
        operation: toolName,
        targetSensitivity: toolSensitivity(toolName),
        agentTrust: 75,
        timeOfDay: 20,
        frequency: 30,
        anomalyScore: result.ok ? 10 : 40,
      });
      this.telemetry.recordMetric("mcp.tool.duration_ms", durationMs, "ms", {
        tool: toolName,
        decision: result.ok ? "ALLOW" : "ERROR",
      });
      if (assessment.level === "critical") {
        this.telemetry.raiseAlert(
          "high-risk-tool",
          "warning",
          `High-risk MCP tool call observed: ${toolName}`,
        );
      }

      const outcomeAudit = await this.recordAudit({
        operation: `mcp.${toolName}.result`,
        target: this.auditTarget(request.args, context),
        decision: "ALLOW",
        reason: result.ok ? "Tool call completed" : `Tool call failed: ${result.error ?? "unknown error"}`,
        severity: result.ok ? "info" : "warning",
        subjectId,
        metadata: {
          correlationId,
          tool: toolName,
          ok: result.ok,
          durationMs,
          riskLevel: assessment.level,
        },
      });
      this.telemetry.endSpan(span, result.ok ? "ok" : "error");
      return {
        ok: result.ok,
        data: result.data,
        error: result.error,
        decision: "ALLOW",
        auditEventId: outcomeAudit.event?.id ?? authorizationAudit.event?.id,
      };
    } catch (error) {
      this.telemetry.endSpan(span, "error");
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
        decision: "DENY",
      };
    }
  }

  /** Invoke a ToolRegistry/MCPIntegration tool through the trusted approval gate. */
  async invokeBrokeredTool(
    tool: ApprovalClass,
    args: Record<string, unknown>,
    context: BrokeredInvocationContext,
    proof?: MCPApprovalAuthorizationProof,
  ): Promise<SecureToolResult> {
    const correlationId = context.correlationId ?? randomUUID();
    const span = this.telemetry.startSpan(`uab.tool ${tool}`, undefined, {
      tool,
      correlationId,
    });
    const started = Date.now();
    const authentication = await this.authenticate(context);
    if (!authentication.ok) {
      const audit = await this.recordAudit({
        operation: `uab.${tool}`,
        target: context.projectId ?? "uab",
        decision: "DENY",
        reason: authentication.reason,
        severity: "warning",
        metadata: { correlationId, tool },
      });
      this.telemetry.endSpan(span, "error");
      return {
        ok: false,
        error: authentication.reason,
        decision: "DENY",
        auditEventId: audit.event?.id,
      };
    }
    if (!this.hasPermission(authentication.subjectId, `uab.${tool}`)) {
      const reason = `RBAC denied: subject ${authentication.subjectId} is not allowed to call uab.${tool}`;
      const audit = await this.recordAudit({
        operation: `uab.${tool}`,
        target: context.projectId ?? "uab",
        decision: "DENY",
        reason,
        severity: "warning",
        subjectId: authentication.subjectId,
        metadata: { correlationId, tool },
      });
      this.telemetry.endSpan(span, "error");
      return { ok: false, error: reason, decision: "DENY", auditEventId: audit.event?.id };
    }

    const result = await this.mcpIntegration.invoke(
      tool,
      args,
      context.agent,
      context.workingDirectory,
      correlationId,
      proof ? { authorization: proof } : undefined,
    );
    const durationMs = Date.now() - started;
    const audit = await this.recordAudit({
      operation: `uab.${tool}`,
      target: context.projectId ?? context.workingDirectory,
      decision: result.success ? "ALLOW" : "DENY",
      reason: result.success ? "Brokered tool authorized and executed" : result.error ?? "Brokered tool denied",
      severity: result.success ? "info" : "warning",
      subjectId: authentication.subjectId,
      metadata: { correlationId, tool, agent: context.agent, durationMs },
    });
    this.telemetry.recordMetric("uab.tool.duration_ms", durationMs, "ms", {
      tool,
      decision: result.success ? "ALLOW" : "DENY",
    });
    this.telemetry.endSpan(span, result.success ? "ok" : "error");
    return {
      ok: result.success,
      data: result.data,
      error: result.error,
      decision: result.success ? "ALLOW" : "DENY",
      auditEventId: audit.event?.id,
    };
  }
}

export function createProductionMcpSecurityRuntime(
  options: ProductionMcpSecurityRuntimeOptions,
): McpSecurityRuntime {
  return new McpSecurityRuntime(options);
}
