/**
 * Made in Zinjira audit log.
 *
 * Metadata-only audit records per docs/specifications/approval-protocol.md §57:
 * Record approval ID, task/project/agent IDs, operation class, canonical target
 * identifier, content hash (not content), decision, timestamps, executor result,
 * and failure reason. Never log secrets, credentials, private file contents, or
 * raw environment variables.
 */

import type { SqlPersistence } from "../core/persistence.js";

export interface AuditEntry {
  readonly timestamp: string;
  readonly event: "approval.requested" | "approval.decided" | "approval.consumed" | "approval.expired" | "approval.cancelled" | "approval.rejected" | "task.transitioned" | "task.cancelled" | "task.failed" | "session.started" | "session.ended";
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

function redactSecrets(value: string | undefined): string | undefined {
  if (!value) return value;
  return value
    .replace(/\b(sk-[A-Za-z0-9_-]{12,}|ghp_[A-Za-z0-9]{16,}|AKIA[0-9A-Z]{16}|Bearer\s+[A-Za-z0-9._-]{12,})\b/gi, "[REDACTED]")
    .replace(/(password|secret|token|api[_-]?key)\s*[:=]\s*\S+/gi, "$1=[REDACTED]");
}

export class AuditLog {
  private entries: AuditEntry[] = [];
  private persistence?: SqlPersistence;

  constructor(persistence?: SqlPersistence) {
    this.persistence = persistence;
  }

  record(entry: Omit<AuditEntry, "timestamp">): void {
    const sanitized: AuditEntry = {
      ...entry,
      target: redactSecrets(entry.target),
      reason: redactSecrets(entry.reason),
      timestamp: new Date().toISOString(),
    };
    this.entries.push(sanitized);
    if (this.persistence) {
      this.persistence.appendAuditEvent(sanitized);
    }
  }

  getEntries(): AuditEntry[] {
    if (this.persistence) {
      return this.persistence.getAuditEvents() as AuditEntry[];
    }
    return [...this.entries];
  }

  getEntriesForTask(taskId: string): AuditEntry[] {
    if (this.persistence) {
      return this.persistence.getAuditEvents(taskId) as AuditEntry[];
    }
    return this.entries.filter((e) => e.taskId === taskId);
  }

  clear(): void {
    this.entries = [];
  }
}
