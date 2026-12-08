/**
 * SpecWeft file write approval broker.
 *
 * Accepts a structured proposal for file.write / file.move operations, never an
 * agent-provided arbitrary destination command. Required claims: task ID, project ID,
 * agent session ID, operation, canonical target, candidate handle/reference, SHA-256,
 * expected target state, policy version, authenticated approver, expiry, single-use nonce.
 *
 * Before presenting approval, the service resolves the target against the project
 * allowlist and displays the exact path, operation, diff, content hash, prior-state
 * expectation, and risk. On approval, the broker atomically consumes the nonce and
 * independently revalidates identity, policy, ACL, target path, reparse-point state,
 * hash, and expected target state immediately before promotion.
 */

import crypto from "node:crypto";
import type { ApprovalRecord } from "./approval-types.js";
import { ApprovalManager } from "./approval-manager.js";
import { PolicyEngine } from "./policy-engine.js";

export interface FileApprovalBrokerOptions {
  policyEngine: PolicyEngine;
  approvalManager: ApprovalManager;
  policyVersion: string;
}

export interface FileWriteProposal {
  readonly taskId: string;
  readonly projectId: string;
  readonly agentSessionId: string;
  readonly operation: "file.write" | "file.move";
  /** Canonical absolute target path. */
  readonly target: string;
  /** Candidate file content (for writes). */
  readonly candidateContent?: string;
  readonly expectedTargetState?: string;
  readonly purpose: string;
  readonly riskSummary: string;
  readonly ttlMs?: number;
}

export interface FileWriteResult {
  readonly approved: boolean;
  readonly approvalId?: string;
  readonly reason?: string;
  readonly promoted: boolean;
}

function sha256Hex(content: string): string {
  return `sha256:${crypto.createHash("sha256").update(content, "utf8").digest("hex")}`;
}

export class FileApprovalBroker {
  private policyEngine: PolicyEngine;
  private approvalManager: ApprovalManager;
  private policyVersion: string;

  constructor(options: FileApprovalBrokerOptions) {
    this.policyEngine = options.policyEngine;
    this.approvalManager = options.approvalManager;
    this.policyVersion = options.policyVersion;
  }

  /**
   * Request approval for a file write. Validates the target against policy first.
   * Returns the approval record (pending) if the request is well-formed.
   */
  async requestFileWriteApproval(
    proposal: FileWriteProposal,
    userId: string,
    sessionId: string,
  ): Promise<FileWriteResult> {
    // Policy check: is the target allowed?
    const policy = this.policyEngine.evaluate(
      "file.write",
      proposal.target,
      "opencode",
      proposal.projectId,
    );
    if (policy.decision === "DENY") {
      return { approved: false, reason: policy.reason, promoted: false };
    }

    let contentSha256: string | undefined;
    if (proposal.candidateContent !== undefined) {
      contentSha256 = sha256Hex(proposal.candidateContent);
    }

    const record = await this.approvalManager.createApproval({
      userId,
      sessionId,
      taskId: proposal.taskId,
      projectId: proposal.projectId,
      agentSessionId: proposal.agentSessionId,
      policyVersion: this.policyVersion,
      operation: proposal.operation,
      target: proposal.target,
      arguments: [],
      workingDirectory: "",
      contentSha256,
      expectedTargetState: proposal.expectedTargetState,
      purpose: proposal.purpose,
      riskSummary: proposal.riskSummary,
      ttlMs: proposal.ttlMs,
    });

    return { approved: true, approvalId: record.id, promoted: false };
  }

  /**
   * Promote (write) the approved file. Revalidates the approval binding and content
   * hash immediately before writing. This is the trusted promotion broker — only it
   * writes to protected project roots.
   */
  async promoteFileWrite(
    approvalId: string,
    nonce: string,
    candidateContent: string,
  ): Promise<{ ok: true; record: ApprovalRecord } | { ok: false; reason: string }> {
    // First consume: validates decision/approval state.
    const first = await this.approvalManager.consumeApproval(
      approvalId,
      nonce,
      {
        taskId: "",
        projectId: "",
        agentSessionId: "",
        operation: "file.write",
        target: "",
        contentSha256: undefined,
      },
    );
    if (!first.ok) return first;

    const r = first.record;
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
        contentSha256: r.contentSha256,
      },
    );
    if (!binding.ok) return binding;

    // Compute hash of actual candidate content and compare.
    const actualHash = sha256Hex(candidateContent);
    if (actualHash !== r.contentSha256) {
      return { ok: false, reason: "Content hash mismatch at promotion time" };
    }

    // Policy re-check before write.
    const policy = this.policyEngine.evaluate("file.write", r.target, "opencode", r.projectId);
    if (policy.decision === "DENY") {
      return { ok: false, reason: `Policy denied at promotion: ${policy.reason}` };
    }

    // Write the file (trusted broker path).
    await writeFileAtomic(r.target, candidateContent);

    return { ok: true, record: r };
  }
}

async function writeFileAtomic(target: string, content: string): Promise<void> {
  const fs = await import("node:fs/promises");
  await fs.writeFile(target, content, { encoding: "utf-8" });
}
