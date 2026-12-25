import crypto from "node:crypto";

/**
 * MIZ Broker Approval Module.
 *
 * Provides approval workflow hooks for MIZ brokers.
 * Integrates with PolicyEngineExtended for policy evaluation.
 *
 * Per docs/specifications/complete-mvp-implementation-master-instruction.md §6.G:
 * project allowlists, path restrictions, excluded paths, operation restrictions,
 * command policies, agent permissions, approval validation, session expiry,
 * task cancellation. Default policy: DENY.
 *
 * Critical: This module does NOT:
 * - Execute any code or modify project files
 * - Bypass approval workflows
 * - Change execution mode from host-native
 *
 * Host-native execution disclosure: NOT a security boundary;
 * child processes inherit user OS permissions.
 */

import type {
  PolicyEvaluation,
  OperationType,
  AgentPermission,
} from "./policy-engine.ts";

/**
 * Broker approval request interface.
 * Sent from broker to agent when approval is needed.
 */
export interface BrokerApprovalRequest {
  /** Operation type being requested */
  operation: OperationType;
  /** Target path or command */
  target: string;
  /** Working directory */
  workingDirectory: string;
  /** Agent making the request */
  agent: "opencode" | "codex" | "claude";
  /** Risk summary */
  riskSummary: string;
  /** Content SHA-256 if applicable */
  contentSha256?: string;
  /** Expected target state if applicable */
  expectedTargetState?: string;
  /** Nonce for single-use approval */
  nonce: string;
  /** Policy evaluation result */
  policyEvaluation: PolicyEvaluation;
  /** Timestamp */
  timestamp: string;
}

/**
 * Broker approval decision interface.
 * Returned by agent to broker after user/agent decision.
 */
export interface BrokerApprovalDecision {
  /** Whether operation is approved */
  approved: boolean;
  /** Reason for decision */
  reason: string;
  /** Updated policy evaluation */
  policyEvaluation: PolicyEvaluation;
  /** Timestamp */
  timestamp: string;
  /** Nonce for tracking */
  nonce: string;
}

/**
 * Policy evaluation broker.
 * Mediates policy evaluations between the policy engine and brokers.
 */
export class PolicyEvaluationBroker {
  /**
   * Create a broker approval request for the given operation.
   * @param operation - OperationType being requested
   * @param target - target path or command
   * @param workingDirectory - working directory context
   * @param agent - agent making the request
   * @param riskSummary - human-readable risk description
   * @param contentSha256 - SHA-256 of file content (for file.write)
   * @param expectedTargetState - expected pre-change state (for file writes)
   * @param policyEvaluation - base policy evaluation
   * @returns BrokerApprovalRequest
   */
  static createApprovalRequest(
    operation: OperationType,
    target: string,
    workingDirectory: string,
    agent: "opencode" | "codex" | "claude",
    riskSummary: string,
    policyEvaluation: PolicyEvaluation,
    contentSha256?: string,
    expectedTargetState?: string,
  ): BrokerApprovalRequest {
    if (policyEvaluation.decision !== "ALLOW") throw new Error("A denied policy decision cannot create an approval request");
    if (!target.trim() || !workingDirectory.trim() || !riskSummary.trim()) throw new Error("Approval target, working directory and risk summary are required");
    if (operation === "file.write") {
      if (!contentSha256 || !/^[a-f0-9]{64}$/i.test(contentSha256)) throw new Error("file.write approval requires a valid content SHA-256");
      if (expectedTargetState !== "absent" && !(typeof expectedTargetState === "string" && /^sha256:[a-f0-9]{64}$/i.test(expectedTargetState))) throw new Error("file.write approval requires an explicit expected target state");
    }
    const nonce = crypto.randomUUID();

    return {
      operation,
      target,
      workingDirectory,
      agent,
      riskSummary,
      contentSha256,
      expectedTargetState,
      nonce,
      policyEvaluation,
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Process a broker approval decision.
   * @param decision - user/agent approval decision
   * @param originalRequest - original approval request
   * @returns Updated policy evaluation reflecting the decision
   */
  static processDecision(
    decision: BrokerApprovalDecision,
    originalRequest: BrokerApprovalRequest,
  ): PolicyEvaluation {
    // This stateless compatibility helper cannot authenticate an approver,
    // enforce expiry, or prevent nonce replay. It must never grant execution.
    if (originalRequest.policyEvaluation.decision !== "ALLOW") {
      return { decision: "DENY", ruleId: "POLICY_DENIED", reason: "A denied policy decision cannot be overridden by broker response" };
    }
    if (!decision.nonce || decision.nonce !== originalRequest.nonce) {
      return { decision: "DENY", ruleId: "APPROVAL_NONCE_MISMATCH", reason: "Approval nonce mismatch" };
    }
    return {
      decision: "DENY",
      ruleId: "APPROVAL_MANAGER_REQUIRED",
      reason: decision.approved
        ? "Stateless broker decisions cannot authorize execution; use ApprovalManager with authenticated identity and atomic single-use consumption"
        : decision.reason || "Operation denied",
    };
  }

  /**
   * Check whether an agent has permission for the given operation.
   * @param agent - agent making the request
   * @param operation - OperationType being requested
   * @param agentPermissions - configured agent permissions
   * @returns true if agent has permission
   */
  static checkAgentPermission(
    agent: "opencode" | "codex" | "claude",
    operation: OperationType,
    agentPermissions: ReadonlyArray<AgentPermission>,
  ): boolean {
    const perm = agentPermissions.find(
      (p) => p.agent === agent && p.allowedOperations.includes(operation),
    );

    if (perm) {
      // Check if approval is required
      if (perm.requiresApprovalFor && perm.requiresApprovalFor.includes(operation)) {
        // Approval required - not automatically permitted
        return false; // Requires separate approval workflow
      }
      return true; // Agent has explicit permission, no approval needed
    }

    // No explicit permission record means deny.
    return false;
  }

  /**
   * Generate a risk summary for the given operation and context.
   * @param operation - OperationType being requested
   * @param target - target path or command
   * @param workingDirectory - working directory context
   * @returns Human-readable risk summary
   */
  static generateRiskSummary(
    operation: OperationType,
    target: string,
    workingDirectory: string,
  ): string {
    const base = `${operation} operation`;

    let details = "";

    switch (operation) {
      case "file.write":
        details = `Target: ${target} within policy working directory ${workingDirectory}`;
        break;
      case "terminal.execute":
        details = `Command: ${target} in working directory ${workingDirectory}`;
        break;
      case "git.commit":
        details = `Git commit in: ${workingDirectory}`;
        break;
      case "git.push":
        details = `Git push to remote, target: ${target}`;
        break;
      case "git.merge":
        details = `Git merge branch in: ${workingDirectory}`;
        break;
      case "git.remote.change":
        details = `Git remote change: ${target}`;
        break;
      case "network.egress":
        details = `Network egress to: ${target}`;
        break;
      case "file.delete":
        details = `File delete: ${target}`;
        break;
      default:
        details = `Operation: ${operation}, target: ${target}`;
    }

    return `${base}: ${details}`;
  }
}

/**
 * Broker approval result for display to user.
 * Formats the approval request into a user-friendly summary.
 */
export class BrokerApprovalResult {
  /**
   * Format an approval request for user display.
   * @param request - BrokerApprovalRequest to format
   * @returns User-friendly approval summary
   */
  static formatForDisplay(request: BrokerApprovalRequest): string {
    const operationLabels: Record<OperationType, string> = {
      "file.write": "File Write",
      "file.move": "File Move",
      "terminal.execute": "Terminal Execute",
      "git.commit": "Git Commit",
      "git.push": "Git Push",
      "git.merge": "Git Merge",
      "git.remote.change": "Git Remote Change",
      "network.egress": "Network Egress",
      "file.delete": "File Delete",
    };

    const label = operationLabels[request.operation] || request.operation;
    const agentLabel = request.agent === "opencode"
      ? "OpenCode"
      : request.agent === "codex"
      ? "Codex"
      : "Claude";

    let summary = `MIZ Operation Approval\n`;
    summary += `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n`;
    summary += `Operation: ${label}\n`;
    summary += `Agent: ${agentLabel}\n`;
    summary += `Target: ${request.target}\n`;
    summary += `Working Directory: ${request.workingDirectory}\n`;
    summary += `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n`;
    summary += `Risk Summary: ${request.riskSummary}\n`;

    if (request.contentSha256) {
      summary += `Content SHA-256: ${request.contentSha256}\n`;
    }

    if (request.expectedTargetState) {
      summary += `Expected Target State: ${request.expectedTargetState}\n`;
    }

    summary += `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n`;
    summary += `Nonce: ${request.nonce}\n`;
    summary += `Policy Decision: ${request.policyEvaluation.decision}\n`;
    summary += `Reason: ${request.policyEvaluation.reason}\n`;
    summary += `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n`;
    summary += `Please respond with: approve or deny\n`;
    summary += `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n`;

    return summary;
  }
}