/**
 * Made in Zinjira approval manager.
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
import type { AuditLog } from "./audit-log.js";
import type { ApprovalRecord, ApprovalDecision, CreateApprovalInput } from "./approval-types.js";

export interface ApprovalManagerOptions {
  persistence: SqlPersistence;
  policyVersion: string;
  defaultTtlMs: number;
  auditLog?: AuditLog;
}

export interface ApprovalConsumeBinding {
  taskId: string;
  projectId: string;
  agentSessionId: string;
  operation: string;
  /** When supplied, the approval must have been decided by this user. */
  decidedBy?: string;
  target: string;
  arguments?: ReadonlyArray<string>;
  workingDirectory?: string;
  contentSha256?: string;
  expectedTargetState?: string;
  policyVersion?: string;
}

function normalizePathForBinding(p: string): string {
  const s = p.replace(/\\/g, "/").replace(/\/+$/, "");
  return process.platform === "win32" ? s.toLowerCase() : s;
}

function arraysEqual(a: ReadonlyArray<string>, b: ReadonlyArray<string>): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export class ApprovalManager {
  private persistence: SqlPersistence;
  private policyVersion: string;
  private defaultTtlMs: number;
  private auditLog?: AuditLog;

  constructor(options: ApprovalManagerOptions) {
    this.persistence = options.persistence;
    this.policyVersion = options.policyVersion;
    this.defaultTtlMs = options.defaultTtlMs;
    this.auditLog = options.auditLog;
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
    this.auditLog?.record({
      event: "approval.requested",
      taskId: record.taskId,
      projectId: record.projectId,
      agentSessionId: record.agentSessionId,
      approvalId: record.id,
      operation: record.operation,
      target: record.target,
      contentSha256: record.contentSha256,
      decision: "pending",
      result: "success",
    });
    return record;
  }

  /** Get an approval by ID. */
  getApproval(id: string): ApprovalRecord | undefined {
    return this.persistence.getApproval(id) as ApprovalRecord | undefined;
  }

  /** List all approvals for a task (or all tasks if omitted). */
  getApprovalsForTask(taskId?: string): ApprovalRecord[] {
    if (taskId) {
      return this.persistence.getApprovalsForTask(taskId) as ApprovalRecord[];
    }
    return this.persistence.listApprovals() as ApprovalRecord[];
  }

  /**
   * List pending (not yet decided) approvals, optionally filtered by task.
   * Expired approvals are not returned as pending.
   */
  listPendingApprovals(taskId?: string): ApprovalRecord[] {
    const nowMs = Date.now();
    const all = taskId
      ? this.persistence.listApprovals({ taskId, decision: "pending" })
      : this.persistence.listApprovals({ decision: "pending" });
    return all.filter((a) => new Date(a.expiresAt).getTime() > nowMs) as ApprovalRecord[];
  }

  /**
   * Decide (approve or deny) a pending approval.
   * Rejects if already decided, expired, or not found.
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
    if (!decidedBy || !decidedBy.trim()) {
      return { ok: false, reason: "Caller identity is required" };
    }
    if (record.userId !== decidedBy) {
      return { ok: false, reason: "Caller is not authorized to decide this approval" };
    }
    if (record.agentSessionId === decidedBy) {
      return { ok: false, reason: "Agent cannot approve its own operation" };
    }
    if (new Date(record.expiresAt) <= new Date()) {
      this.persistence.updateApproval({ id, decision: "expired", failureReason: "Expired before decision" });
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
    this.auditLog?.record({
      event: "approval.decided",
      taskId: updated.taskId,
      projectId: updated.projectId,
      agentSessionId: updated.agentSessionId,
      approvalId: updated.id,
      operation: updated.operation,
      target: updated.target,
      contentSha256: updated.contentSha256,
      decision,
      result: "success",
    });
    return { ok: true, record: updated };
  }

  /**
   * Consume a single-use approval atomically before executing the operation.
   * Rejects if not approved, expired, already consumed, or any bound claim mismatches.
   */
  async consumeApproval(
    id: string,
    nonce: string,
    expectedBinding: ApprovalConsumeBinding,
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
      this.persistence.updateApproval({ id, decision: "expired", failureReason: "Approval expired" });
      return { ok: false, reason: `Approval ${id} expired` };
    }

    // Re-validate caller authorization when a caller identity is supplied.
    if (expectedBinding.decidedBy !== undefined) {
      if (!record.decidedBy || record.decidedBy !== expectedBinding.decidedBy) {
        return { ok: false, reason: "Caller is not authorized to consume this approval" };
      }
      if (record.decidedBy === record.agentSessionId) {
        return { ok: false, reason: "Agent cannot approve its own operation" };
      }
      if (record.userId !== record.decidedBy) {
        return { ok: false, reason: "Caller is not authorized to consume this approval" };
      }
    }

    // Re-validate ALL bound claims: any change invalidates the approval.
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
    if (normalizePathForBinding(record.target) !== normalizePathForBinding(expectedBinding.target)) {
      return { ok: false, reason: "Target mismatch" };
    }
    if (expectedBinding.arguments !== undefined || record.arguments.length > 0) {
      const expectedArgs = expectedBinding.arguments ?? [];
      if (!arraysEqual(record.arguments, expectedArgs)) {
        return { ok: false, reason: "Arguments mismatch" };
      }
    }
    if (
      expectedBinding.workingDirectory !== undefined &&
      normalizePathForBinding(record.workingDirectory) !==
        normalizePathForBinding(expectedBinding.workingDirectory)
    ) {
      return { ok: false, reason: "Working directory mismatch" };
    }
    if (
      expectedBinding.contentSha256 !== undefined &&
      record.contentSha256 !== expectedBinding.contentSha256
    ) {
      return { ok: false, reason: "Content hash mismatch" };
    }
    if (
      (expectedBinding.expectedTargetState !== undefined ||
        record.expectedTargetState !== undefined) &&
      record.expectedTargetState !== expectedBinding.expectedTargetState
    ) {
      return { ok: false, reason: "Expected target state mismatch" };
    }
    if (
      expectedBinding.policyVersion !== undefined &&
      record.policyVersion !== expectedBinding.policyVersion
    ) {
      return { ok: false, reason: "Policy version mismatch" };
    }

    const now = new Date().toISOString();
    const consumed = this.persistence.consumeApprovalAtomic(id, nonce, now);
    if (!consumed) {
      return { ok: false, reason: `Approval ${id} could not be atomically consumed (already consumed or state changed)` };
    }

    const updated = this.getApproval(id)!;
    this.auditLog?.record({
      event: "approval.consumed",
      taskId: updated.taskId,
      projectId: updated.projectId,
      agentSessionId: updated.agentSessionId,
      approvalId: updated.id,
      operation: updated.operation,
      target: updated.target,
      contentSha256: updated.contentSha256,
      decision: "consumed",
      result: "success",
    });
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
    this.auditLog?.record({
      event: "approval.expired",
      taskId: record.taskId,
      projectId: record.projectId,
      agentSessionId: record.agentSessionId,
      approvalId: record.id,
      operation: record.operation,
      target: record.target,
      decision: "expired",
      result: "success",
    });
    return true;
  }

  /**
   * Cancel a pending approval. Cancelled approvals cannot be consumed.
   */
  async cancelApproval(id: string): Promise<boolean> {
    const record = this.getApproval(id);
    if (!record) return false;
    if (record.decision !== "pending" && record.decision !== "approved") return false;

    this.persistence.updateApproval({ id, decision: "cancelled" });
    this.auditLog?.record({
      event: "approval.cancelled",
      taskId: record.taskId,
      projectId: record.projectId,
      agentSessionId: record.agentSessionId,
      approvalId: record.id,
      operation: record.operation,
      target: record.target,
      decision: "cancelled",
      result: "success",
    });
    return true;
  }

  /**
   * Revoke a session: all pending or unconsumed approved requests for that session are cancelled.
   */
  async revokeSession(sessionId: string): Promise<number> {
    return this.persistence.revokeApprovalsForSession(sessionId, new Date().toISOString());
  }

  /**
   * Expire all approvals past their expiry time. Called periodically.
   */
  async expireAllPastDue(): Promise<number> {
    return this.persistence.expirePastDueApprovals(new Date().toISOString());
  }
}
