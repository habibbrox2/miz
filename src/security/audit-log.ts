/**
 * SpecWeft audit log.
 *
 * Metadata-only audit records per docs/specifications/approval-protocol.md §57:
 * Record approval ID, task/project/agent IDs, operation class, canonical target
 * identifier, content hash (not content), decision, timestamps, executor result,
 * and failure reason. Never log secrets, credentials, private file contents, or
 * raw environment variables.
 */

export interface AuditEntry {
  readonly timestamp: string;
  readonly event: "approval.requested" | "approval.decided" | "approval.consumed" | "approval.expired" | "approval.cancelled" | "task.transitioned" | "task.cancelled" | "task.failed" | "session.started" | "session.ended";
  readonly taskId: string;
  readonly projectId: string;
  readonly agentSessionId?: string;
  readonly approvalId?: string;
  readonly operation?: string;
  readonly target?: string; // canonical path or executable identifier, not content
  readonly contentSha256?: string; // hash only, never content
  readonly decision?: string;
  readonly reason?: string;
  readonly result?: "success" | "failure";
}

export class AuditLog {
  private entries: AuditEntry[] = [];

  record(entry: Omit<AuditEntry, "timestamp">): void {
    this.entries.push({ ...entry, timestamp: new Date().toISOString() });
  }

  getEntries(): AuditEntry[] {
    return [...this.entries];
  }

  getEntriesForTask(taskId: string): AuditEntry[] {
    return this.entries.filter((e) => e.taskId === taskId);
  }

  clear(): void {
    this.entries = [];
  }
}
