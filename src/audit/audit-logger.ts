import crypto from "node:crypto";

/**
 * MIZ in-memory audit event buffer. This module is not a durable or tamper-evident
 * compliance archive; production compliance requires an external append-only store.
 *
 * MIZ Audit Logging and Compliance.
 *
 * Comprehensive audit trail for all operations, compliance reporting
 * (SOC 2, ISO 27001), retention policies, archival, SIEM integration.
 */

export type AuditSeverity = "info" | "warning" | "error" | "critical";
export type ComplianceFramework = "SOC2" | "ISO27001" | "GDPR" | "HIPAA" | "NONE";

export interface AuditEvent {
  readonly id: string;
  readonly timestamp: string;
  readonly tenantId?: string;
  readonly subjectId?: string;
  readonly operation: string;
  readonly target: string;
  readonly decision: "ALLOW" | "DENY";
  readonly reason: string;
  readonly severity: AuditSeverity;
  readonly metadata?: Record<string, unknown>;
}

const SENSITIVE_FIELD_PATTERN = /(?:api[_-]?key|token|secret|password|authorization|cookie|credential|private[_-]?key)/i;
const SECRET_VALUE_PATTERN = /\b(sk-[A-Za-z0-9_-]{12,}|gh[pou]_[A-Za-z0-9]{16,}|AKIA[0-9A-Z]{16}|Bearer\s+[A-Za-z0-9._-]{12,})\b/gi;

function redactString(value: string): string {
  return value
    .replace(SECRET_VALUE_PATTERN, "[REDACTED]")
    .replace(/(password|secret|token|api[_-]?key)\s*[:=]\s*\S+/gi, "$1=[REDACTED]");
}

function redactValue(value: unknown, fieldName = ""): unknown {
  if (SENSITIVE_FIELD_PATTERN.test(fieldName)) return "[REDACTED]";
  if (typeof value === "string") return redactString(value);
  if (Array.isArray(value)) return value.map((item) => redactValue(item));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, nested]) => [key, redactValue(nested, key)]),
    );
  }
  return value;
}

export interface RetentionPolicy {
  readonly framework: ComplianceFramework;
  readonly retentionDays: number;
  readonly archiveAfterDays?: number;
  readonly deleteAfterDays?: number;
}

export interface ComplianceReport {
  readonly framework: ComplianceFramework;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly totalEvents: number;
  readonly allowedCount: number;
  readonly deniedCount: number;
  readonly criticalCount: number;
  readonly generatedAt: string;
}

export interface SIEMExporter {
  (events: AuditEvent[]): Promise<void>;
}

export class AuditLogger {
  private events: AuditEvent[] = [];
  private retention: RetentionPolicy;
  private siemExporter?: SIEMExporter;
  private maxEvents: number;
  private siemExportFailures = 0;
  private pendingExports = new Set<Promise<void>>();

  constructor(options?: {
    retention?: RetentionPolicy;
    siemExporter?: SIEMExporter;
    maxEvents?: number;
  }) {
    this.retention = options?.retention ?? { framework: "NONE", retentionDays: 90 };
    this.siemExporter = options?.siemExporter;
    this.maxEvents = options?.maxEvents ?? 100000;
    if (!Number.isSafeInteger(this.retention.retentionDays) || this.retention.retentionDays < 1) throw new Error("retentionDays must be a positive integer");
    if (!Number.isSafeInteger(this.maxEvents) || this.maxEvents < 1 || this.maxEvents > 10_000_000) throw new Error("maxEvents must be an integer between 1 and 10000000");
  }

  /** Log an audit event. */
  log(event: Omit<AuditEvent, "id" | "timestamp">): AuditEvent {
    if (!event.operation?.trim() || !event.target?.trim() || !event.reason?.trim()) throw new Error("Audit operation, target and reason are required");
    if (event.decision !== "ALLOW" && event.decision !== "DENY") throw new Error("Invalid audit decision");
    if (!["info", "warning", "error", "critical"].includes(event.severity)) throw new Error("Invalid audit severity");
    const full: AuditEvent = {
      ...event,
      target: redactString(event.target),
      reason: redactString(event.reason),
      metadata: event.metadata ? redactValue(structuredClone(event.metadata)) as Record<string, unknown> : undefined,
      id: `audit-${crypto.randomUUID()}`,
      timestamp: new Date().toISOString(),
    };
    this.events.push(full);
    // Enforce max events (drop oldest)
    if (this.events.length > this.maxEvents) {
      this.events.splice(0, this.events.length - this.maxEvents);
    }
    // Async SIEM export; failures are counted and can be awaited through flushExports().
    if (this.siemExporter) {
      let pending: Promise<void>;
      pending = Promise.resolve()
        .then(() => this.siemExporter!([full]))
        .catch(() => { this.siemExportFailures++; })
        .finally(() => this.pendingExports.delete(pending));
      this.pendingExports.add(pending);
    }
    return full;
  }

  /** Query events with filters. */
  query(filters?: {
    tenantId?: string;
    subjectId?: string;
    operation?: string;
    decision?: "ALLOW" | "DENY";
    severity?: AuditSeverity;
    since?: string;
    until?: string;
    limit?: number;
  }): AuditEvent[] {
    if (filters?.limit !== undefined && (!Number.isSafeInteger(filters.limit) || filters.limit < 1)) throw new Error("Audit query limit must be a positive integer");
    let result = [...this.events];
    if (filters?.tenantId) result = result.filter((e) => e.tenantId === filters.tenantId);
    if (filters?.subjectId) result = result.filter((e) => e.subjectId === filters.subjectId);
    if (filters?.operation) result = result.filter((e) => e.operation === filters.operation);
    if (filters?.decision) result = result.filter((e) => e.decision === filters.decision);
    if (filters?.severity) result = result.filter((e) => e.severity === filters.severity);
    if (filters?.since) result = result.filter((e) => e.timestamp >= filters.since!);
    if (filters?.until) result = result.filter((e) => e.timestamp <= filters.until!);
    if (filters?.limit) result = result.slice(-filters.limit);
    return result.map((event) => ({ ...event, metadata: event.metadata ? structuredClone(event.metadata) : undefined }));
  }

  /** Generate compliance report for a framework. */
  generateComplianceReport(
    framework: ComplianceFramework,
    periodStart: string,
    periodEnd: string,
  ): ComplianceReport {
    const inPeriod = this.events.filter(
      (e) => e.timestamp >= periodStart && e.timestamp <= periodEnd,
    );
    return {
      framework,
      periodStart,
      periodEnd,
      totalEvents: inPeriod.length,
      allowedCount: inPeriod.filter((e) => e.decision === "ALLOW").length,
      deniedCount: inPeriod.filter((e) => e.decision === "DENY").length,
      criticalCount: inPeriod.filter((e) => e.severity === "critical").length,
      generatedAt: new Date().toISOString(),
    };
  }

  /** Apply retention policy: archive/delete old events. */
  applyRetention(now: Date = new Date()): { archived: number; deleted: number } {
    if (!Number.isFinite(now.getTime())) throw new Error("Retention reference date is invalid");
    const cutoff = new Date(now.getTime() - this.retention.retentionDays * 86400000);
    const toDelete = this.events.filter((e) => new Date(e.timestamp) < cutoff);
    this.events = this.events.filter((e) => new Date(e.timestamp) >= cutoff);
    return { archived: 0, deleted: toDelete.length };
  }

  /** Export all events (for archival). */
  exportEvents(): AuditEvent[] {
    return this.events.map((event) => ({ ...event, metadata: event.metadata ? structuredClone(event.metadata) : undefined }));
  }

  /** Import validated event records (restore source integrity must be verified by the caller). */
  importEvents(events: AuditEvent[]): void {
    for (const event of events) {
      if (!event || typeof event.id !== "string" || !event.id.trim() || !Number.isFinite(Date.parse(event.timestamp)) || !event.operation?.trim() || !event.target?.trim() || !event.reason?.trim() || (event.decision !== "ALLOW" && event.decision !== "DENY") || !["info", "warning", "error", "critical"].includes(event.severity)) {
        throw new Error("Invalid audit event record");
      }
    }
    const known = new Set(this.events.map((event) => event.id));
    for (const event of events) {
      if (!known.has(event.id)) {
        this.events.push({
          ...event,
          target: redactString(event.target),
          reason: redactString(event.reason),
          metadata: event.metadata ? redactValue(structuredClone(event.metadata)) as Record<string, unknown> : undefined,
        });
        known.add(event.id);
      }
    }
    if (this.events.length > this.maxEvents) this.events.splice(0, this.events.length - this.maxEvents);
  }

  /** Wait for pending SIEM exports and expose failures for operational monitoring. */
  async flushExports(): Promise<void> {
    await Promise.all([...this.pendingExports]);
  }

  getSiemExportFailures(): number {
    return this.siemExportFailures;
  }

  /** Clear all events. */
  clear(): void {
    this.events = [];
  }

  /** Get event count. */
  get count(): number {
    return this.events.length;
  }
}

export default AuditLogger;
