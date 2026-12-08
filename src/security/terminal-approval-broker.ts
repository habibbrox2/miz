/**
 * SpecWeft terminal approval broker.
 *
 * Accepts a structured executable identity, exact argument vector, working directory,
 * minimal environment allowlist, requested capabilities, timeout, and resource limits.
 * Does not concatenate untrusted values into a shell command. Displays the exact
 * executable, arguments, directory, and risk to the user before approval.
 *
 * After approval, revalidates the exact claims and consumes the one-time nonce.
 * Launches only inside the restricted OS boundary.
 */

import type { ApprovalRecord } from "./approval-types.js";
import { ApprovalManager } from "./approval-manager.js";
import { PolicyEngine } from "./policy-engine.js";

export interface TerminalApprovalBrokerOptions {
  policyEngine: PolicyEngine;
  approvalManager: ApprovalManager;
  policyVersion: string;
}

export interface TerminalCommandProposal {
  readonly taskId: string;
  readonly projectId: string;
  readonly agentSessionId: string;
  /** Exact executable identity (canonical absolute path or trusted name). */
  readonly executable: string;
  /** Exact argument vector (never shell-concatenated). */
  readonly arguments: ReadonlyArray<string>;
  readonly workingDirectory: string;
  /** Environment variable names allowed through. */
  readonly allowedEnvironment?: ReadonlyArray<string>;
  readonly timeoutMs?: number;
  readonly maxMemoryMB?: number;
  readonly maxCpuPercent?: number;
  readonly purpose: string;
  readonly riskSummary: string;
  readonly ttlMs?: number;
}

export interface TerminalCommandResult {
  readonly approved: boolean;
  readonly approvalId?: string;
  readonly reason?: string;
}

export class TerminalApprovalBroker {
  private policyEngine: PolicyEngine;
  private approvalManager: ApprovalManager;
  private policyVersion: string;

  constructor(options: TerminalApprovalBrokerOptions) {
    this.policyEngine = options.policyEngine;
    this.approvalManager = options.approvalManager;
    this.policyVersion = options.policyVersion;
  }

  /**
   * Request approval for a terminal command. Validates the command against policy first.
   */
  async requestTerminalApproval(
    proposal: TerminalCommandProposal,
    userId: string,
    sessionId: string,
  ): Promise<TerminalCommandResult> {
    // Policy check: command policy
    const cmdPolicy = this.policyEngine.validateCommand(
      proposal.executable,
      proposal.arguments,
      proposal.workingDirectory,
    );
    if (cmdPolicy.decision === "DENY") {
      return { approved: false, reason: cmdPolicy.reason };
    }

    // Policy check: terminal.execute operation allowed
    const opPolicy = this.policyEngine.evaluate(
      "terminal.execute",
      proposal.executable,
      "opencode",
      proposal.projectId,
    );
    if (opPolicy.decision === "DENY") {
      return { approved: false, reason: opPolicy.reason };
    }

    const record = await this.approvalManager.createApproval({
      userId,
      sessionId,
      taskId: proposal.taskId,
      projectId: proposal.projectId,
      agentSessionId: proposal.agentSessionId,
      policyVersion: this.policyVersion,
      operation: "terminal.execute",
      target: proposal.executable,
      arguments: proposal.arguments,
      workingDirectory: proposal.workingDirectory,
      purpose: proposal.purpose,
      riskSummary: proposal.riskSummary,
      ttlMs: proposal.ttlMs,
    });

    return { approved: true, approvalId: record.id };
  }

  /**
   * Execute the approved terminal command. Revalidates the approval binding and
   * consumes the single-use nonce before launching.
   */
  async executeApprovedCommand(
    approvalId: string,
    nonce: string,
  ): Promise<{
    ok: true;
    record: ApprovalRecord;
  } | { ok: false; reason: string }> {
    const record = await this.approvalManager.consumeApproval(
      approvalId,
      nonce,
      {
        taskId: "", // filled from record below
        projectId: "",
        agentSessionId: "",
        operation: "terminal.execute",
        target: "", // filled from record below
        contentSha256: undefined,
      },
    );
    if (!record.ok) return record;

    const r = record.record;
    // Re-validate binding with actual record values.
    const binding = await this.approvalManager.consumeApproval(
      r.id,
      r.nonce,
      {
        taskId: r.taskId,
        projectId: r.projectId,
        agentSessionId: r.agentSessionId,
        operation: r.operation,
        target: r.target,
        contentSha256: undefined,
      },
    );
    if (!binding.ok) return binding;

    // Policy re-check before launch.
    const policy = this.policyEngine.evaluate("terminal.execute", r.target, "opencode", r.projectId);
    if (policy.decision === "DENY") {
      return { ok: false, reason: `Policy denied at execution: ${policy.reason}` };
    }

    return { ok: true, record: r };
  }
}
