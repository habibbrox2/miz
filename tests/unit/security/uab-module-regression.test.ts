import { describe, expect, it, vi } from "vitest";
import { AuditLogger } from "../../../src/audit/audit-logger.js";
import { BrokerIntegration } from "../../../src/mcp/broker-integration.js";
import { Telemetry } from "../../../src/monitoring/telemetry.js";
import { PerformanceBenchmarks, ConnectionPool } from "../../../src/performance/performance-benchmarks.js";
import { RiskScoringEngine } from "../../../src/risk/risk-scoring-engine.js";
import { ModelAdapterDeployment } from "../../../src/integration/model-adapters.js";
import { OpenCodeDesktopIntegration } from "../../../src/integration/opencode-desktop.js";

describe("UAB operational module regressions", () => {
  it("bounds audit memory, validates imported events and reports SIEM failures", async () => {
    const logger = new AuditLogger({
      maxEvents: 2,
      retention: { framework: "NONE", retentionDays: 30 },
      siemExporter: async () => { throw new Error("offline"); },
    });
    const event = (operation: string) => ({
      operation, target: "F:/workspace/a.txt", decision: "DENY" as const,
      reason: "policy", severity: "warning" as const,
    });
    logger.log(event("one"));
    logger.log(event("two"));
    logger.log(event("three"));
    await logger.flushExports();
    expect(logger.count).toBe(2);
    expect(logger.getSiemExportFailures()).toBe(3);
    expect(() => logger.importEvents([{ ...logger.exportEvents()[0], timestamp: "invalid" }])).toThrow("Invalid audit event");
    const exported = logger.exportEvents();
    expect(exported).toHaveLength(2);
  });

  it("uses unique telemetry IDs and rejects invalid metrics and span reuse", () => {
    const telemetry = new Telemetry();
    const first = telemetry.startSpan("request");
    const second = telemetry.startSpan("request");
    expect(first.traceId).not.toBe(second.traceId);
    telemetry.endSpan(first);
    expect(telemetry.getSpanDuration(first)).not.toBeNull();
    expect(() => telemetry.endSpan(first)).toThrow("already ended");
    expect(() => telemetry.recordMetric("latency", Number.NaN)).toThrow("finite value");
    expect(telemetry.raiseAlert("queue", "critical", "queue stalled").id).not.toBe(
      telemetry.raiseAlert("queue", "critical", "queue stalled").id,
    );
  });

  it("validates risk inputs and configuration bounds", () => {
    const risk = new RiskScoringEngine();
    expect(() => risk.assess({
      operation: "file.write", targetSensitivity: 101, agentTrust: 10,
      timeOfDay: 10, frequency: 10, anomalyScore: 10,
    })).toThrow("between 0 and 100");
    expect(() => new RiskScoringEngine({ minThreshold: 80, maxThreshold: 20 })).toThrow("Invalid risk threshold");
    const assessment = risk.assess({
      operation: "file.write", targetSensitivity: 50, agentTrust: 50,
      timeOfDay: 10, frequency: 10, anomalyScore: 10,
    });
    expect(assessment.score).toBeGreaterThanOrEqual(0);
    expect(assessment.score).toBeLessThanOrEqual(100);
  });

  it("implements bounded LRU caching and rejects invalid benchmark settings", async () => {
    const cache = PerformanceBenchmarks.createCache<string, number>(2);
    cache.set("a", 1);
    cache.set("b", 2);
    expect(cache.get("a")).toBe(1);
    cache.getOrSet("c", () => 3);
    expect(cache.has("a")).toBe(true);
    expect(cache.has("b")).toBe(false);
    expect(() => PerformanceBenchmarks.createCache(0)).toThrow("maxSize");
    await expect(PerformanceBenchmarks.run("empty", () => undefined, 0)).rejects.toThrow("iterations");
    expect(() => new ConnectionPool(() => ({}), { minSize: 2, maxSize: 1 })).toThrow("Pool sizes");
  });

  it("does not silently fail over to another model provider without explicit policy", async () => {
    const deployment = new ModelAdapterDeployment();
    const fallbackInvoke = vi.fn(async () => "fallback");
    deployment.registerAdapter({ id: "opencode", name: "OpenCode", available: true, invoke: async () => { throw new Error("primary down"); } });
    deployment.registerAdapter({ id: "codex", name: "Codex", available: true, invoke: fallbackInvoke });
    await expect(deployment.invokeWithFailover("prompt", "opencode")).rejects.toThrow("primary down");
    expect(fallbackInvoke).not.toHaveBeenCalled();

    deployment.setFailoverConfig({ primary: "opencode", fallbacks: ["codex"], maxRetries: 1, retryDelayMs: 0 });
    await expect(deployment.invokeWithFailover("prompt")).resolves.toEqual({ provider: "codex", result: "fallback" });
    expect(() => deployment.setFailoverConfig({ primary: "opencode", fallbacks: ["opencode"], maxRetries: 1, retryDelayMs: 0 })).toThrow("unique");
  });

  it("keeps OpenCode approval display state separate from actual authorization", () => {
    const desktop = new OpenCodeDesktopIntegration();
    desktop.showApproval({ approvalId: "approval-1", operation: "file.write", target: "F:/workspace/a.txt", riskSummary: "write", status: "pending" });
    expect(desktop.updateApprovalStatus("approval-1", "approved")).toBe(false);
    expect(desktop.getApprovalDisplay("approval-1")?.status).toBe("pending");
    expect(desktop.reflectBrokerApprovalStatus("approval-1", "approved")).toBe(true);
    expect(desktop.getApprovalDisplay("approval-1")?.status).toBe("approved");
  });

  it("redacts secrets in audit targets, reasons, metadata and imported events", () => {
    const logger = new AuditLogger();
    logger.log({
      operation: "terminal.execute",
      target: "curl -H 'Authorization: Bearer abcdefghijklmnop1234' https://example.test",
      decision: "DENY",
      reason: "token=supersecret blocked",
      severity: "warning",
      metadata: {
        password: "hunter2",
        nested: { apiKey: "raw-key" },
        note: `leaked ghp_1234567890abcdefghij token=${'x'.repeat(12)}`,
      },
    });
    const [event] = logger.exportEvents();
    expect(event.target).not.toContain("abcdefghijklmnop1234");
    expect(event.reason).not.toContain("supersecret");
    expect(JSON.stringify(event.metadata)).not.toContain("hunter2");
    expect(JSON.stringify(event.metadata)).not.toContain("raw-key");
    expect(JSON.stringify(event.metadata)).not.toContain("ghp_1234567890abcdefghij");
    expect(JSON.stringify(event.metadata)).toContain("[REDACTED]");

    logger.importEvents([{
      ...event,
      id: "audit-imported",
      target: "secret=imported-value",
      metadata: { secret: "imported-secret" },
    }]);
    const imported = logger.exportEvents().find((entry) => entry.id === "audit-imported");
    expect(imported?.target).not.toContain("imported-value");
    expect(JSON.stringify(imported?.metadata)).not.toContain("imported-secret");
  });

  it("denies malformed broker gateway responses", async () => {
    const broker = new BrokerIntegration();
    broker.registerGateway("bad", {
      evaluate: async () => ({
        correlationId: "wrong-correlation", decision: "ALLOW", reason: "ok",
        evaluatedAt: new Date().toISOString(), protocolVersion: "1.0",
      }),
      healthCheck: async () => true,
    });
    const result = await broker.evaluateThrough("bad", "file.write", "F:/workspace/a.txt");
    expect(result.decision).toBe("DENY");
    expect(result.reason).toContain("mismatched");
  });
});
