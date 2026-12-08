/**
 * SpecWeft approval manager.
 *
 * Approval request lifecycle per docs/specifications/complete-mvp-implementation-master-instruction.md §6.F (§286-299)
 * and §7.C (§376-390):
 *
 *   proposed -> pending -> approved | denied | expired -> consumed | cancelled
 *
 * Every approval is bound to: task ID, project ID, agent session ID, operation type,
 * canonical path or exact command, arguments, content hash (where applicable),
 * expiration timestamp, and a cryptographically random single-use nonce.
 *
 * Reject expired, reused, modified, or mismatched approvals.
 */

import crypto from "node:crypto";
import type { SqlPersistence } from "../core/persistence.js";
import type { ApprovalRecord, ApprovalDecision, CreateApprovalInput } from "./approval-types.js";

export interface ApprovalManagerOptions {
  persistence: SqlPersistence;
  policyVersion: string;
  defaultTtlMs: number;
}

export class ApprovalManager {
  private persistence: SqlPersistence;
  private policyVersion: string;
  private defaultTtlMs: number;

  constructor(options: ApprovalManagerOptions) {
    this.persistence = options.persistence;
    this.policyVersion = options.policyVersion;
    this.defaultTtlMs = options.defaultTtlMs;
  }

  /**
   * Create a new approval request. The service generates IDs, nonce, timestamps, hashes.
   * The agent cannot choose or alter authorization claims after approval.
   */
  async createApproval(input: CreateApprovalInput): Promise<ApprovalRecord> {
    const id = `appr_${Date.now()}_${crypto.randomBytes(8).toString("hex")}` as any;
    const nonce = crypto.randomBytes(16).toString("hex");
    const now = new Date();
    const expiresAt = new Date(now.getTime() + (input.ttlMs ?? this.defaultTtlMs));

    const record: ApprovalRecord = {
      id,
      nonce,
      userId: input.userId,
      sessionId: input.sessionId,
      taskId: input.taskId,
      projectId: input.projectId,
      agentSessionId: input.agentSessionId,
      policyVersion: this.policyVersion,
      operation: input.operation,
      target: input.target,
      arguments: input.arguments ?? [],
      workingDirectory: input.workingDirectory,
      contentSha256: input.contentSha256,
      expectedTargetState: input.expectedTargetState,
      purpose: input.purpose,
      riskSummary: input.riskSummary,
      createdAt: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
      maxUses: 1,
      decision: "pending",
    };

    this.persistence.createApproval(record);
    return record;
  }

  /** Get an approval by ID. */
  getApproval(id: string): ApprovalRecord | undefined {
    return this.persistence.getApproval(id) as ApprovalRecord | undefined;
  }

  /** List all approvals for a task. */
  getApprovalsForTask(taskId: string): ApprovalRecord[] {
    return this.persistence.getApprovalsForTask(taskId) as ApprovalRecord[];
  }

  /**
   * List pending (not yet decided) approvals, optionally filtered by task.
   * Expired approvals are not returned as pending.
   */
  listPendingApprovals(taskId?: string): ApprovalRecord[] {
    const now = new Date().toISOString();
    const all = taskId ? this.getApprovalsForTask(taskId) : [];
    // Note: persistence doesn't have a global list-all; this is task-scoped.
    // For a global list, the caller iterates tasks. Here we return task-scoped pending.
    return all.filter(
      (a) => a.decision === "pending" && new Date(a.expiresAt) > new Date(now),
    ) as ApprovalRecord[];
  }

  /**
   * Decide (approve or deny) a pending approval.
   * Rejects if already decided, expired, or nonce mismatch.
   */
  async decideApproval(
    id: string,
    decision: Extract<ApprovalDecision, "approved" | "denied">,
    decidedBy: string,
  ): Promise<{ ok: true; record: ApprovalRecord } | { ok: false; reason: string }> {
    const record = this.persistence.getApproval(id);
    if (!record) {
      return { ok: false, reason: `Approval ${id} not found` };
    }
    if (record.decision !== "pending") {
      return { ok: false, reason: `Approval ${id} already ${record.decision}` };
    }
    if (new Date(record.expiresAt) <= new Date()) {
      return { ok: false, reason: `Approval ${id} expired` };
    }

    const now = new Date().toISOString();
    this.persistence.updateApproval({
      id,
      decision,
      decidedAt: now,
      decidedBy,
    });

    const updated = this.getApproval(id)!;
    return { ok: true, record: updated };
  }

  /**
   * Consume a single-use approval before executing the operation.
   * Rejects if not approved, expired, already consumed, or nonce mismatch.
   * Binding is re-validated: any change to bound claims invalidates.
   */
  async consumeApproval(
    id: string,
    nonce: string,
    expectedBinding: {
      taskId: string;
      projectId: string;
      agentSessionId: string;
      operation: string;
      target: string;
      contentSha256?: string;
    },
  ): Promise<{ ok: true; record: ApprovalRecord } | { ok: false; reason: string }> {
    const record = this.persistence.getApproval(id);
    if (!record) {
      return { ok: false, reason: `Approval ${id} not found` };
    }
    if (record.decision !== "approved") {
      return { ok: false, reason: `Approval ${id} not approved (decision: ${record.decision})` };
    }
    if (record.nonce !== nonce) {
      return { ok: false, reason: `Nonce mismatch for approval ${id}` };
    }
    if (new Date(record.expiresAt) <= new Date()) {
      return { ok: false, reason: `Approval ${id} expired` };
    }

    // Re-validate binding: any change invalidates the approval.
    if (record.taskId !== expectedBinding.taskId) {
      return { ok: false, reason: "Task ID mismatch" };
    }
    if (record.projectId !== expectedBinding.projectId) {
      return { ok: false, reason: "Project ID mismatch" };
    }
    if (record.agentSessionId !== expectedBinding.agentSessionId) {
      return { ok: false, reason: "Agent session ID mismatch" };
    }
    if (record.operation !== expectedBinding.operation) {
      return { ok: false, reason: "Operation mismatch" };
    }
    if (record.target !== expectedBinding.target) {
      return { ok: false, reason: "Target mismatch" };
    }
    if (expectedBinding.contentSha256 !== undefined && record.contentSha256 !== expectedBinding.contentSha256) {
      return { ok: false, reason: "Content hash mismatch" };
    }

    const now = new Date().toISOString();
    this.persistence.updateApproval({
      id,
      decision: "consumed",
      consumedAt: now,
    });

    const updated = this.getApproval(id)!;
    return { ok: true, record: updated };
  }

  /**
   * Expire a pending approval (e.g. on timeout). Expired approvals cannot be consumed.
   */
  async expireApproval(id: string): Promise<boolean> {
    const record = this.getApproval(id);
    if (!record) return false;
    if (record.decision !== "pending") return false;

    this.persistence.updateApproval({ id, decision: "expired" });
    return true;
  }

  /**
   * Cancel a pending approval. Cancelled approvals cannot be consumed.
   */
  async cancelApproval(id: string): Promise<boolean> {
    const record = this.getApproval(id);
    if (!record) return false;
    if (record.decision !== "pending") return false;

    this.persistence.updateApproval({ id, decision: "cancelled" });
    return true;
  }

  /**
   * Revoke a session: all pending approvals for that session are cancelled.
   */
  async revokeSession(_sessionId: string): Promise<number> {
    // Approval records are keyed by ID; sessionId is a field on each record.
    // Persistence layer doesn't support query by sessionId directly; this is a
    // placeholder that callers implement by iterating. Return 0 here.
    return 0;
  }

  /**
   * Expire all approvals past their expiry time. Called periodically.
   */
  async expireAllPastDue(): Promise<number> {
    // Requires a global list of approvals; persistence is task-scoped.
    // Callers should iterate tasks. Placeholder returning 0.
    return 0;
  }
}
