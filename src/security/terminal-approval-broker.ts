/**
 * Made in Zinjira terminal approval broker.
 *
 * Validates and records an exact command proposal, requires a single-use human
 * approval, then runs the command directly on the host under the current user's
 * OS permissions. No separate sandbox, VM, restricted token, or Job Object is used.
 *
 * This broker is an approval/process-supervision layer, NOT an OS security boundary.
 * Native agent tools may execute commands outside this broker.
 */

import type { ApprovalRecord } from "./approval-types.js";
import { ApprovalManager } from "./approval-manager.js";
import { PolicyEngine } from "./policy-engine.js";
import {
  buildHostExecutionEnv,
  executeOnHost,
  type HostExecResult,
} from "./host-execution.js";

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
  readonly purpose: string;
  readonly riskSummary: string;
  readonly ttlMs?: number;
}

export interface TerminalCommandResult {
  readonly approved: boolean;
  readonly approvalId?: string;
  readonly nonce?: string;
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
   * Request approval for a terminal command. Validates the command and working
   * directory against policy first.
   */
  async requestTerminalApproval(
    proposal: TerminalCommandProposal,
    userId: string,
    sessionId: string,
  ): Promise<TerminalCommandResult> {
    const cmdPolicy = this.policyEngine.validateCommand(
      proposal.executable,
      proposal.arguments,
      proposal.workingDirectory,
      proposal.allowedEnvironment,
    );
    if (cmdPolicy.decision === "DENY") {
      return { approved: false, reason: cmdPolicy.reason };
    }

    const opPolicy = this.policyEngine.evaluate(
      "terminal.execute",
      proposal.workingDirectory,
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

    return { approved: true, approvalId: record.id, nonce: record.nonce };
  }

  /**
   * Execute an approved terminal command directly on the host.
   * Revalidates all bound claims and atomically consumes the single-use nonce ONCE.
   */
  async executeApprovedCommand(
    approvalId: string,
    nonce: string,
    execOptions: {
      taskId?: string;
      projectId?: string;
      agentSessionId?: string;
      executable?: string;
      arguments?: ReadonlyArray<string>;
      workingDirectory?: string;
      allowedEnvironment?: ReadonlyArray<string>;
      timeoutMs?: number;
      /** Maximum captured bytes per output stream (default 64 KiB). */
      maxOutputBytes?: number;
      skipExecutionForDryRun?: boolean;
    } = {},
  ): Promise<
    | {
        ok: true;
        record: ApprovalRecord;
        execution?: HostExecResult;
      }
    | { ok: false; reason: string }
  > {
    const existing = this.approvalManager.getApproval(approvalId);
    if (!existing) {
      return { ok: false, reason: `Approval ${approvalId} not found` };
    }

    const executable = execOptions.executable ?? existing.target;
    const args = execOptions.arguments ?? existing.arguments;
    const workingDirectory = execOptions.workingDirectory ?? existing.workingDirectory;

    // Policy re-check before consumption or execution.
    const cmdPolicy = this.policyEngine.validateCommand(
      executable,
      args,
      workingDirectory,
      execOptions.allowedEnvironment,
    );
    if (cmdPolicy.decision === "DENY") {
      return { ok: false, reason: `Command policy denied at execution: ${cmdPolicy.reason}` };
    }

    const opPolicy = this.policyEngine.evaluate(
      "terminal.execute",
      workingDirectory,
      "opencode",
      execOptions.projectId ?? existing.projectId,
    );
    if (opPolicy.decision === "DENY") {
      return { ok: false, reason: `Policy denied at execution: ${opPolicy.reason}` };
    }

    // Atomically consume single-use approval ONCE with full binding.
    const consumed = await this.approvalManager.consumeApproval(approvalId, nonce, {
      taskId: execOptions.taskId ?? existing.taskId,
      projectId: execOptions.projectId ?? existing.projectId,
      agentSessionId: execOptions.agentSessionId ?? existing.agentSessionId,
      operation: "terminal.execute",
      target: executable,
      arguments: args,
      workingDirectory,
      policyVersion: this.policyVersion,
    });
    if (!consumed.ok) {
      return consumed;
    }

    if (execOptions.skipExecutionForDryRun) {
      return { ok: true, record: consumed.record };
    }

    const hostEnv = buildHostExecutionEnv(execOptions.allowedEnvironment ?? []);
    const execution = await executeOnHost({
      executable,
      args,
      cwd: workingDirectory,
      env: hostEnv,
      timeoutMs: execOptions.timeoutMs ?? 30_000,
      maxOutputBytes: execOptions.maxOutputBytes ?? 65_536,
    });

    return { ok: true, record: consumed.record, execution };
  }
}
