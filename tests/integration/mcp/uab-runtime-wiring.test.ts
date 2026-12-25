import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SqlPersistence } from "../../../src/core/persistence.js";
import { EventHandler } from "../../../src/core/event-handler.js";
import { TaskManager } from "../../../src/core/task-manager.js";
import { GitService } from "../../../src/core/git-service.js";
import { ApprovalManager } from "../../../src/security/approval-manager.js";
import { OpencodeIntegration } from "../../../src/mcp/opencode-integration.js";
import { EnterprisePolicyEngine } from "../../../src/security/enterprise-policy.js";
import { PolicyIsolation } from "../../../src/policy/policy-isolation.js";
import { RBACModule } from "../../../src/security/rbac-module.js";
import { TaskOrchestrationStore } from "../../../src/core/task-orchestration-store.js";
import {
  createDefaultRbac,
  createProductionMcpSecurityRuntime,
  extractMcpRuntimeContext,
  type McpSecurityRuntime,
} from "../../../src/mcp/uab-runtime.js";

const ISSUER = "https://issuer.example";
const SECRET = "test-signing-secret-at-least-32-chars";
const PROVIDER_ID = "oidc";

function base64UrlJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

function signToken(
  payload: { sub: string; iss: string; exp: number; aud?: string },
  secret = SECRET,
): string {
  const header = base64UrlJson({ alg: "HS256", typ: "JWT" });
  const body = base64UrlJson(payload);
  const signature = crypto
    .createHmac("sha256", Buffer.from(secret, "utf8"))
    .update(`${header}.${body}`)
    .digest("base64url");
  return `${header}.${body}.${signature}`;
}

function tokenFor(subject: string, overrides: { secret?: string; exp?: number; iss?: string } = {}): string {
  return signToken(
    {
      sub: subject,
      iss: overrides.iss ?? ISSUER,
      aud: "miz-client",
      exp: overrides.exp ?? Math.floor(Date.now() / 1000) + 300,
    },
    overrides.secret,
  );
}

function readAuditFile(filePath: string): Array<Record<string, unknown>> {
  if (!fs.existsSync(filePath)) return [];
  return fs
    .readFileSync(filePath, "utf8")
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

const tempDirs: string[] = [];

async function makeHarness(options: {
  requireIdentityToken?: boolean;
  rbac?: RBACModule;
  enterprisePolicy?: EnterprisePolicyEngine;
  policyIsolation?: PolicyIsolation;
  auditLogPath?: string;
} = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "miz-uab-runtime-"));
  tempDirs.push(root);
  const statePath = path.join(root, "state", "orchestration.json");
  const persistence = new SqlPersistence({ dbPath: path.join(root, "state", "miz.db") });
  await persistence.init();
  const orchestrationStore = new TaskOrchestrationStore({ statePath });
  const events = new EventHandler();
  const taskManager = new TaskManager({ persistence, events, orchestrationStore });
  const gitService = new GitService();
  const approvalManager = new ApprovalManager({
    persistence,
    policyVersion: "1.0",
    defaultTtlMs: 3600_000,
  });
  const integration = new OpencodeIntegration({
    taskManager,
    gitService,
    approvalManager,
    orchestrationStore,
  });
  const auditLogPath = options.auditLogPath ?? path.join(root, "audit", "audit.jsonl");
  const runtime = createProductionMcpSecurityRuntime({
    auditLogPath,
    approvalManager,
    policyVersion: "1.0",
    identity: {
      providerId: PROVIDER_ID,
      issuer: ISSUER,
      name: "Test OIDC",
      clientId: "miz-client",
      secret: SECRET,
    },
    requireIdentityToken: options.requireIdentityToken,
    rbac: options.rbac,
    enterprisePolicy: options.enterprisePolicy,
    policyIsolation: options.policyIsolation,
  });
  return {
    root,
    auditLogPath,
    runtime,
    persistence,
    approvalManager,
    integration,
    cleanup: () => {
      persistence.close();
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("MCP runtime UAB and enterprise wiring", () => {
  it("verifies signed identity tokens and denies invalid, expired, or missing tokens", async () => {
    const rbac = createDefaultRbac("local-user");
    rbac.assignRole({
      subjectId: "alice",
      roleId: "miz-admin",
      grantedBy: "test-admin",
      grantedAt: new Date().toISOString(),
      revoked: false,
    });
    const h = await makeHarness({ requireIdentityToken: true, rbac });
    try {
      const dispatch = vi.fn(async () => ({ ok: true, data: { tasks: [] } }));
      const valid = await h.runtime.runToolCall({
        name: "miz.list_tasks",
        args: {},
        context: { identityToken: tokenFor("alice"), projectId: "proj-1" },
        dispatch,
      });
      expect(valid.ok).toBe(true);
      expect(valid.decision).toBe("ALLOW");
      expect(dispatch).toHaveBeenCalledTimes(1);

      const wrongSignature = await h.runtime.runToolCall({
        name: "miz.list_tasks",
        args: {},
        context: { identityToken: tokenFor("alice", { secret: "different-secret-32-characters!!" }), projectId: "proj-1" },
        dispatch,
      });
      expect(wrongSignature.ok).toBe(false);
      expect(wrongSignature.decision).toBe("DENY");
      expect(wrongSignature.error).toContain("Identity verification failed");

      const expired = await h.runtime.runToolCall({
        name: "miz.list_tasks",
        args: {},
        context: { identityToken: tokenFor("alice", { exp: Math.floor(Date.now() / 1000) - 60 }), projectId: "proj-1" },
        dispatch,
      });
      expect(expired.ok).toBe(false);
      expect(expired.error).toContain("Identity verification failed");

      const missing = await h.runtime.runToolCall({
        name: "miz.list_tasks",
        args: {},
        context: { projectId: "proj-1" },
        dispatch,
      });
      expect(missing.ok).toBe(false);
      expect(missing.error).toContain("identity token is required");
      expect(dispatch).toHaveBeenCalledTimes(1);

      await h.runtime.auditLogger.flushExports();
      const events = readAuditFile(h.auditLogPath);
      expect(events.some((event) => event.decision === "DENY" && String(event.reason).includes("Identity verification failed"))).toBe(true);
      expect(events.some((event) => event.decision === "ALLOW" && event.subjectId === "alice")).toBe(true);
    } finally {
      h.cleanup();
    }
  });

  it("enforces RBAC permissions and writes durable redacted audit records", async () => {
    const rbac = createDefaultRbac("local-user");
    rbac.assignRole({
      subjectId: "viewer-user",
      roleId: "miz-viewer",
      grantedBy: "test-admin",
      grantedAt: new Date().toISOString(),
      revoked: false,
    });
    const h = await makeHarness({ rbac });
    try {
      const dispatch = vi.fn(async () => ({ ok: true, data: [] }));
      const allowed = await h.runtime.runToolCall({
        name: "miz.list_tasks",
        args: {},
        context: { identityToken: tokenFor("viewer-user"), projectId: "project-token=supersecret" },
        dispatch,
      });
      expect(allowed.ok).toBe(true);
      expect(dispatch).toHaveBeenCalledTimes(1);

      const denied = await h.runtime.runToolCall({
        name: "miz.git.execute",
        args: { approvalId: "a", nonce: "n", operation: "commit", cwd: h.root },
        context: { identityToken: tokenFor("viewer-user"), projectId: "proj-1" },
        dispatch,
      });
      expect(denied.ok).toBe(false);
      expect(denied.decision).toBe("DENY");
      expect(denied.error).toContain("RBAC denied");
      expect(dispatch).toHaveBeenCalledTimes(1);

      // Unknown token subject has no role assignment and is denied by default.
      const unknown = await h.runtime.runToolCall({
        name: "miz.list_tasks",
        args: {},
        context: { identityToken: tokenFor("unassigned-user"), projectId: "proj-1" },
        dispatch,
      });
      expect(unknown.ok).toBe(false);
      expect(unknown.error).toContain("RBAC denied");

      await h.runtime.auditLogger.flushExports();
      const raw = fs.readFileSync(h.auditLogPath, "utf8");
      expect(raw).not.toContain("supersecret");
      const events = readAuditFile(h.auditLogPath);
      expect(events.some((event) => event.operation === "mcp.miz.git.execute" && event.decision === "DENY")).toBe(true);
      expect(events.some((event) => event.operation === "mcp.miz.list_tasks" && event.decision === "ALLOW")).toBe(true);
      expect(events.some((event) => event.operation === "mcp.miz.list_tasks.result" && event.decision === "ALLOW")).toBe(true);
    } finally {
      h.cleanup();
    }
  });

  it("fails closed before dispatch when the durable audit sink cannot write", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "miz-uab-audit-fail-"));
    tempDirs.push(root);
    const blocker = path.join(root, "not-a-directory");
    fs.writeFileSync(blocker, "blocker", "utf8");
    const h = await makeHarness({ auditLogPath: path.join(blocker, "audit.jsonl") });
    try {
      const dispatch = vi.fn(async () => ({ ok: true }));
      const result = await h.runtime.runToolCall({
        name: "miz.list_tasks",
        args: {},
        context: { projectId: "proj-1" },
        dispatch,
      });
      expect(result.ok).toBe(false);
      expect(result.decision).toBe("DENY");
      expect(result.error).toContain("Durable audit write failed");
      expect(dispatch).not.toHaveBeenCalled();
      expect(h.runtime.auditLogger.getSiemExportFailures()).toBeGreaterThan(0);
    } finally {
      h.cleanup();
    }
  });

  it("enforces policy isolation and enterprise policy for configured contexts", async () => {
    const isolation = new PolicyIsolation();
    isolation.registerProject({
      projectId: "proj-1",
      tenantId: "tenant-1",
      allowedOperations: ["miz.list_tasks", "miz.git.request_commit", "miz.git.request_push"],
      allowedPaths: [process.cwd()],
      deniedPaths: [],
      sharedResources: [],
    });

    const enterprisePolicy = new EnterprisePolicyEngine();
    const now = new Date().toISOString();
    enterprisePolicy.registerTenant({
      tenantId: "tenant-1",
      version: "1.0.0",
      createdAt: now,
      updatedAt: now,
      conditionalRules: [],
      defaultDecision: "DENY",
      projectAllowlist: [{ id: "work", pathPrefix: process.cwd() }],
      excludedPaths: [],
      operationRules: [
        { id: "allow-commit", operation: "git.commit", effect: "ALLOW", reason: "commit allowed", enabled: true },
      ],
      commandPolicies: [],
      agentPermissions: [
        {
          agent: "opencode",
          allowedOperations: ["git.commit"],
          allowedProjects: ["proj-1"],
          requiresApprovalFor: [],
        },
      ],
      sessionExpiryMs: 3600_000,
    });

    const h = await makeHarness({ policyIsolation: isolation, enterprisePolicy });
    try {
      const dispatch = vi.fn(async () => ({ ok: true, data: { created: true } }));

      const allowedIsolation = await h.runtime.runToolCall({
        name: "miz.list_tasks",
        args: {},
        context: { projectId: "proj-1", workingDirectory: process.cwd() },
        dispatch,
      });
      expect(allowedIsolation.ok).toBe(true);

      const deniedIsolation = await h.runtime.runToolCall({
        name: "miz.git.status",
        args: { cwd: process.cwd() },
        context: { projectId: "proj-1", workingDirectory: process.cwd() },
        dispatch,
      });
      expect(deniedIsolation.ok).toBe(false);
      expect(deniedIsolation.error).toContain("Policy isolation denied");
      expect(dispatch).toHaveBeenCalledTimes(1);

      const allowedEnterprise = await h.runtime.runToolCall({
        name: "miz.git.request_commit",
        args: { cwd: process.cwd(), message: "test", taskId: "t1", userId: "u1", sessionId: "s1" },
        context: {
          tenantId: "tenant-1",
          projectId: "proj-1",
          workingDirectory: process.cwd(),
          agent: "opencode",
        },
        dispatch,
      });
      expect(allowedEnterprise.ok).toBe(true);
      expect(dispatch).toHaveBeenCalledTimes(2);

      const deniedEnterprise = await h.runtime.runToolCall({
        name: "miz.git.request_push",
        args: { cwd: process.cwd(), remote: "origin", branch: "main", taskId: "t1", userId: "u1", sessionId: "s1" },
        context: {
          tenantId: "tenant-1",
          projectId: "proj-1",
          workingDirectory: process.cwd(),
          agent: "opencode",
        },
        dispatch,
      });
      expect(deniedEnterprise.ok).toBe(false);
      expect(deniedEnterprise.error).toContain("Enterprise policy denied");
      expect(dispatch).toHaveBeenCalledTimes(2);

      const missingTenant = await h.runtime.runToolCall({
        name: "miz.git.request_commit",
        args: { cwd: process.cwd(), message: "test", taskId: "t1", userId: "u1", sessionId: "s1" },
        context: { projectId: "proj-1", workingDirectory: process.cwd(), agent: "opencode" },
        dispatch,
      });
      expect(missingTenant.ok).toBe(false);
      expect(missingTenant.error).toContain("Tenant context is required");
    } finally {
      h.cleanup();
    }
  });

  it("authorizes brokered MCPIntegration tools through ApprovalManager and blocks replay", async () => {
    const h: {
      root: string;
      auditLogPath: string;
      runtime: McpSecurityRuntime;
      persistence: SqlPersistence;
      approvalManager: ApprovalManager;
      cleanup: () => void;
    } = await makeHarness();
    try {
      const handler = vi.fn(async (_tool, args: Record<string, unknown>) => ({
        success: true,
        data: { command: args.command },
      }));
      h.runtime.mcpIntegration.registerHandler("terminal.execute", handler);
      const args = { command: "node", arguments: ["--version"], workingDirectory: h.root };
      const record = await h.approvalManager.createApproval({
        userId: "user-1",
        sessionId: "session-1",
        taskId: "task-1",
        projectId: "proj-1",
        agentSessionId: "agent-session-1",
        policyVersion: "1.0",
        operation: "terminal.execute",
        target: "node",
        arguments: ["--version"],
        workingDirectory: h.root,
        purpose: "test terminal execution",
        riskSummary: "test",
        ttlMs: 60_000,
      });
      const proof = {
        approvalId: record.id,
        nonce: record.nonce,
        taskId: "task-1",
        projectId: "proj-1",
        agentSessionId: "agent-session-1",
        decidedBy: "user-1",
      };
      const context = {
        agent: "opencode" as const,
        workingDirectory: h.root,
        projectId: "proj-1",
      };

      const beforeApproval = await h.runtime.invokeBrokeredTool("terminal.execute", args, context, proof);
      expect(beforeApproval.ok).toBe(false);
      expect(beforeApproval.error).toContain("Authorization denied");
      expect(handler).not.toHaveBeenCalled();

      const decision = await h.approvalManager.decideApproval(record.id, "approved", "user-1");
      expect(decision.ok).toBe(true);

      const executed = await h.runtime.invokeBrokeredTool("terminal.execute", args, context, proof);
      expect(executed.ok).toBe(true);
      expect(executed.decision).toBe("ALLOW");
      expect(handler).toHaveBeenCalledTimes(1);
      expect(handler.mock.calls[0][1].command).toBe("node");

      const replay = await h.runtime.invokeBrokeredTool("terminal.execute", args, context, proof);
      expect(replay.ok).toBe(false);
      expect(replay.decision).toBe("DENY");
      expect(handler).toHaveBeenCalledTimes(1);

      const withoutProof = await h.runtime.invokeBrokeredTool("terminal.execute", args, context);
      expect(withoutProof.ok).toBe(false);

      await h.runtime.auditLogger.flushExports();
      const events = readAuditFile(h.auditLogPath);
      const brokered = events.filter((event) => event.operation === "uab.terminal.execute");
      expect(brokered.some((event) => event.decision === "ALLOW")).toBe(true);
      expect(brokered.some((event) => event.decision === "DENY")).toBe(true);
    } finally {
      h.cleanup();
    }
  });

  it("extracts runtime context from MCP request metadata", () => {
    const context = extractMcpRuntimeContext(
      {
        _meta: {
          miz: {
            token: "meta-token",
            tenantId: "tenant-1",
            projectId: "project-1",
            workingDirectory: "F:/workspace",
            agent: "codex",
            taskId: "task-1",
            agentSessionId: "session-1",
            correlationId: "corr-12345678",
          },
        },
      },
      { projectId: "arg-project" },
    );
    expect(context).toMatchObject({
      identityToken: "meta-token",
      tenantId: "tenant-1",
      projectId: "project-1",
      workingDirectory: "F:/workspace",
      agent: "codex",
      taskId: "task-1",
      agentSessionId: "session-1",
      correlationId: "corr-12345678",
    });
    const fallback = extractMcpRuntimeContext({}, { projectId: "arg-project", cwd: "F:/arg" });
    expect(fallback.projectId).toBe("arg-project");
    expect(fallback.workingDirectory).toBe("F:/arg");
  });
});
