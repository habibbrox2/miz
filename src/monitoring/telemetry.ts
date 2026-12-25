import crypto from "node:crypto";

/**
 * MIZ Distributed Tracing and Monitoring.
 *
 * OpenTelemetry integration, performance metrics collection,
 * latency tracking, alerting and anomaly detection.
 */

export interface Span {
  readonly traceId: string;
  readonly spanId: string;
  readonly parentSpanId?: string;
  readonly name: string;
  readonly startTime: number;
  endTime?: number;
  readonly attributes: Record<string, unknown>;
  status: "ok" | "error" | "unset";
}

export interface Metric {
  readonly name: string;
  readonly value: number;
  readonly unit: string;
  readonly timestamp: number;
  readonly labels?: Record<string, string>;
}

export interface Alert {
  readonly id: string;
  readonly name: string;
  readonly severity: "info" | "warning" | "critical";
  readonly message: string;
  readonly timestamp: number;
  readonly resolved: boolean;
}

export class Telemetry {
  private spans: Span[] = [];
  private metrics: Metric[] = [];
  private alerts: Alert[] = [];
  private maxSpans = 10000;
  private maxMetrics = 50000;
  private maxAlerts = 10000;

  /** Start a new span. */
  startSpan(name: string, parentSpanId?: string, attributes: Record<string, unknown> = {}): Span {
    if (!name.trim()) throw new Error("Span name is required");
    if (parentSpanId !== undefined && !parentSpanId.trim()) throw new Error("parentSpanId cannot be empty");
    const span: Span = {
      traceId: this.generateTraceId(),
      spanId: this.generateSpanId(),
      parentSpanId,
      name,
      startTime: Date.now(),
      attributes: { ...attributes },
      status: "unset",
    };
    this.spans.push(span);
    if (this.spans.length > this.maxSpans) {
      this.spans.splice(0, this.spans.length - this.maxSpans);
    }
    return span;
  }

  /** End a span. */
  endSpan(span: Span, status: Span["status"] = "ok"): void {
    if (!this.spans.includes(span)) throw new Error("Span does not belong to this telemetry instance");
    if (span.endTime !== undefined) throw new Error("Span has already ended");
    const endTime = Date.now();
    if (endTime < span.startTime) throw new Error("Span end time precedes start time");
    span.endTime = endTime;
    span.status = status;
  }

  /** Record a metric. */
  recordMetric(name: string, value: number, unit = "", labels?: Record<string, string>): void {
    if (!name.trim() || !Number.isFinite(value)) throw new Error("Metric name and finite value are required");
    this.metrics.push({ name, value, unit, timestamp: Date.now(), labels: labels ? { ...labels } : undefined });
    if (this.metrics.length > this.maxMetrics) {
      this.metrics.splice(0, this.metrics.length - this.maxMetrics);
    }
  }

  /** Get span duration. */
  getSpanDuration(span: Span): number | null {
    if (span.endTime === undefined) return null;
    return span.endTime - span.startTime;
  }

  /** Raise an alert. */
  raiseAlert(name: string, severity: Alert["severity"], message: string): Alert {
    if (!name.trim() || !message.trim() || !["info", "warning", "critical"].includes(severity)) throw new Error("Alert name, message and valid severity are required");
    const alert: Alert = {
      id: `alert-${crypto.randomUUID()}`,
      name,
      severity,
      message,
      timestamp: Date.now(),
      resolved: false,
    };
    this.alerts.push(alert);
    if (this.alerts.length > this.maxAlerts) this.alerts.splice(0, this.alerts.length - this.maxAlerts);
    return alert;
  }

  /** Resolve an alert. */
  resolveAlert(alertId: string): boolean {
    const a = this.alerts.find((x) => x.id === alertId);
    if (!a) return false;
    (a as { resolved: boolean }).resolved = true;
    return true;
  }

  getSpans(limit?: number): Span[] {
    if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1)) throw new Error("Span limit must be a positive integer");
    if (limit !== undefined) return this.spans.slice(-limit);
    return [...this.spans];
  }

  getMetrics(name?: string): Metric[] {
    if (name) return this.metrics.filter((m) => m.name === name);
    return [...this.metrics];
  }

  getAlerts(unresolvedOnly = false): Alert[] {
    if (unresolvedOnly) return this.alerts.filter((a) => !a.resolved);
    return [...this.alerts];
  }

  /** Anomaly detection: flag if metric exceeds threshold. */
  checkAnomaly(metricName: string, threshold: number): boolean {
    if (!metricName.trim() || !Number.isFinite(threshold)) throw new Error("Metric name and finite threshold are required");
    const recent = this.metrics.filter((m) => m.name === metricName).slice(-5);
    if (recent.length === 0) return false;
    const avg = recent.reduce((s, m) => s + m.value, 0) / recent.length;
    return avg > threshold;
  }

  private generateTraceId(): string {
    return `trace-${crypto.randomUUID()}`;
  }

  private generateSpanId(): string {
    return `span-${crypto.randomUUID()}`;
  }
}

export default Telemetry;
