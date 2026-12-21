/**
 * Made in Zinjira approval types.
 *
 * Per docs/specifications/complete-mvp-implementation-master-instruction.md §6.F (§286-299)
 * and §7.C (§376-390): approval binding to task/project/session/operation/canonical
 * path-or-command/arguments/content-hash/expiration/single-use nonce. Reject expired,
 * reused, modified, or mismatched approvals.
 */

import type { ApprovalId } from "../core/task-types.js";

export type ApprovalClass =
  | "file.write"
  | "file.move"
  | "terminal.execute"
  | "git.commit"
  | "git.push"
  | "git.merge"
  | "git.remote.change"
  | "network.egress"
  | "file.delete";

export type ApprovalDecision = "proposed" | "pending" | "approved" | "denied" | "expired" | "consumed" | "cancelled";

export interface ApprovalRecord {
  readonly id: ApprovalId;
  /** Cryptographically random single-use nonce. */

  readonly nonce: string;
  /** Authenticated user/session identity that granted the approval. */
  readonly userId: string;
  readonly sessionId: string;
  readonly taskId: string;
  readonly projectId: string;
  readonly agentSessionId: string;
  readonly policyVersion: string;
  readonly operation: ApprovalClass;

  /** Canonical absolute target path (file ops) or exact executable (terminal ops). */
  readonly target: string;
  /** Exact argument vector (terminal ops) or empty array (file ops). */
  readonly arguments: ReadonlyArray<string>;
  readonly workingDirectory: string;

  /** SHA-256 of proposed file content (file writes); undefined for terminal ops. */
  readonly contentSha256?: string;
  /** Expected pre-change target state for replacements (file writes). */
  readonly expectedTargetState?: string;

  /** Human-readable purpose and risk summary. */
  readonly purpose: string;
  readonly riskSummary: string;

  readonly createdAt: string; // ISO timestamp
  readonly expiresAt: string; // ISO timestamp
  readonly maxUses: 1; // single-use

  readonly decision: ApprovalDecision;
  readonly decidedAt?: string;
  readonly decidedBy?: string;
  readonly consumedAt?: string;
  readonly revokedAt?: string;
  readonly failureReason?: string;
}

/** Input to create a new approval request. The service generates IDs, nonce, timestamps, hashes. */
export interface CreateApprovalInput {
  readonly userId: string;
  readonly sessionId: string;
  readonly taskId: string;
  readonly projectId: string;
  readonly agentSessionId: string;
  readonly policyVersion: string;
  readonly operation: ApprovalClass;
  readonly target: string;
  readonly arguments?: ReadonlyArray<string>;
  readonly workingDirectory: string;
  readonly contentSha256?: string;
  readonly expectedTargetState?: string;
  readonly purpose: string;
  readonly riskSummary: string;
  readonly ttlMs?: number;
}

/** Decision lifecycle: proposed -> pending -> approved | denied | expired -> consumed | cancelled */
export const APPROVAL_DECISIONS: ReadonlySet<ApprovalDecision> = new Set([
  "proposed",
  "pending",
  "approved",
  "denied",
  "expired",
  "consumed",
  "cancelled",
]);

export function isTerminalDecision(decision: ApprovalDecision): boolean {
  return (
    decision === "approved" ||
    decision === "denied" ||
    decision === "expired" ||
    decision === "consumed" ||
    decision === "cancelled"
  );
}

export function isConsumableDecision(decision: ApprovalDecision): boolean {
  return decision === "approved";
}
