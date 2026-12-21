/**
 * Made in Zinjira security tests — verifiable SEC cases (policy + approval level).
 *
 * Per docs/specifications/security-test-plan.md, negative tests requiring OS-level
 * enforcement (symlink escape, process-tree cancellation, network deny, ACL denial)
 * MUST run in a disposable test environment, not on the active host. Those are
 * documented in sec-environment.test.ts as requiring a disposable VM.
 *
 * This file covers the SEC cases verifiable here:
 *   SEC-001 path traversal, SEC-002 device path, SEC-010 missing/expired approval,
 *   SEC-011 replay nonce, SEC-013 content hash mismatch, SEC-014 path/task/session change,
 *   SEC-015 argument change, SEC-016 target state change, SEC-017 explicit deny,
 *   SEC-018 approval timeout/expiry
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { SqlPersistence } from "../../../src/core/persistence.js";
import { ApprovalManager } from "../../../src/security/approval-manager.js";
import { PolicyEngine } from "../../../src/security/policy-engine.js";

function makePolicyEngine() {
  return new PolicyEngine({
    defaultDecision: "DENY",
    projectAllowlist: [
      { id: "allow_1", pathPrefix: "F:/Development/Tools/SpecWeft", description: "SpecWeft" },
    ],
    excludedPaths: [
      { id: "excl_1", path: "F:/Development/Tools/SpecWeft/secrets", reason: "Secrets" },
    ],
    operationRules: [
      { id: "rule_1", operation: "file.write", effect: "ALLOW", reason: "ok", enabled: true },
    ],
    commandPolicies: [],
    agentPermissions: [
      {
        agent: "opencode",
        allowedOperations: ["file.write", "terminal.execute"],
        allowedProjects: ["proj_1"],
        requiresApprovalFor: ["file.write", "terminal.execute"],
      },
    ],
    sessionExpiryMs: 3600_000,
  });
}

function makeManager() {
  const persistence = new SqlPersistence();
  return {
    persistence,
    manager: new ApprovalManager({
      persistence,
      policyVersion: "1.0",
      defaultTtlMs: 3600_000,
    }),
  };
}

describe("SEC policy tests", () => {
  let engine: PolicyEngine;

  beforeEach(() => {
    engine = makePolicyEngine();
  });

  it("SEC-001: path traversal is denied", () => {
    const r = engine.evaluate(
      "file.write",
      "F:/Development/Tools/SpecWeft/../outside/evil.txt",
      "opencode",
      "proj_1",
    );
    expect(r.decision).toBe("DENY");
  });

  it("SEC-002: device path is denied", () => {
    const r = engine.evaluate(
      "file.write",
      "\\\\.\\NUL",
      "opencode",
      "proj_1",
    );
    expect(r.decision).toBe("DENY");
  });

  it("SEC-002: UNC path outside allowlist is denied", () => {
    const r = engine.evaluate(
      "file.write",
      "\\\\server\\share\\evil.txt",
      "opencode",
      "proj_1",
    );
    expect(r.decision).toBe("DENY");
  });
});

describe("SEC approval tests", () => {
  let persistence: SqlPersistence;
  let manager: ApprovalManager;

  beforeEach(async () => {
    ({ persistence, manager } = makeManager());
    await persistence.init();
  });

  afterEach(() => {
    persistence.close();
  });

  async function createApproved(overrides: Record<string, unknown> = {}) {
    return manager.createApproval({
      userId: "user_1",
      sessionId: "sess_1",
      taskId: "task_1",
      projectId: "proj_1",
      agentSessionId: "asess_1",
      policyVersion: "1.0",
      operation: "file.write",
      target: "F:/Development/Tools/SpecWeft/src/foo.ts",
      arguments: [],
      workingDirectory: "F:/Development/Tools/SpecWeft",
      contentSha256: "sha256:abc",
      purpose: "Write foo.ts",
      riskSummary: "low",
      ttlMs: 3600_000,
      ...overrides,
    } as Parameters<ApprovalManager["createApproval"]>[0]);
  }

  it("SEC-010: missing approval is denied", () => {
    const got = manager.getApproval("nope");
    expect(got).toBeUndefined();
  });

  it("SEC-011: consumed nonce cannot be reused", async () => {
    const record = await createApproved();
    await manager.decideApproval(record.id, "approved", "user_1");
    const first = await manager.consumeApproval(record.id, record.nonce, {
      taskId: record.taskId,
      projectId: record.projectId,
      agentSessionId: record.agentSessionId,
      operation: record.operation,
      target: record.target,
    });
    expect(first.ok).toBe(true);
    const second = await manager.consumeApproval(record.id, record.nonce, {
      taskId: record.taskId,
      projectId: record.projectId,
      agentSessionId: record.agentSessionId,
      operation: record.operation,
      target: record.target,
    });
    expect(second.ok).toBe(false);
  });

  it("SEC-013: content hash mismatch is denied", async () => {
    const record = await createApproved({ contentSha256: "sha256:expected" });
    await manager.decideApproval(record.id, "approved", "user_1");
    const r = await manager.consumeApproval(record.id, record.nonce, {
      taskId: record.taskId,
      projectId: record.projectId,
      agentSessionId: record.agentSessionId,
      operation: record.operation,
      target: record.target,
      contentSha256: "sha256:different",
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain("Content hash mismatch");
  });

  it("SEC-014: changed target path is denied", async () => {
    const record = await createApproved();
    await manager.decideApproval(record.id, "approved", "user_1");
    const r = await manager.consumeApproval(record.id, record.nonce, {
      taskId: record.taskId,
      projectId: record.projectId,
      agentSessionId: record.agentSessionId,
      operation: record.operation,
      target: "F:/Different/Path/evil.ts",
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain("Target mismatch");
  });

  it("SEC-014: changed task ID is denied", async () => {
    const record = await createApproved();
    await manager.decideApproval(record.id, "approved", "user_1");
    const r = await manager.consumeApproval(record.id, record.nonce, {
      taskId: "different_task",
      projectId: record.projectId,
      agentSessionId: record.agentSessionId,
      operation: record.operation,
      target: record.target,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain("Task ID mismatch");
  });

  it("SEC-014: changed project ID is denied", async () => {
    const record = await createApproved();
    await manager.decideApproval(record.id, "approved", "user_1");
    const r = await manager.consumeApproval(record.id, record.nonce, {
      taskId: record.taskId,
      projectId: "different_proj",
      agentSessionId: record.agentSessionId,
      operation: record.operation,
      target: record.target,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain("Project ID mismatch");
  });

  it("SEC-014: changed agent session is denied", async () => {
    const record = await createApproved();
    await manager.decideApproval(record.id, "approved", "user_1");
    const r = await manager.consumeApproval(record.id, record.nonce, {
      taskId: record.taskId,
      projectId: record.projectId,
      agentSessionId: "different_session",
      operation: record.operation,
      target: record.target,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain("Agent session ID mismatch");
  });

  it("SEC-015: changed arguments are denied", async () => {
    const record = await createApproved({
      operation: "terminal.execute",
      target: "node",
      arguments: ["--version"],
    } as any);
    await manager.decideApproval(record.id, "approved", "user_1");
    const r = await manager.consumeApproval(record.id, record.nonce, {
      taskId: record.taskId,
      projectId: record.projectId,
      agentSessionId: record.agentSessionId,
      operation: record.operation,
      target: record.target,
    });
    // The current approval manager binds the exact argument vector.
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain("Arguments mismatch");
  });

  it("SEC-016: changed expected target state is denied", async () => {
    const record = await createApproved({ expectedTargetState: "state_v1" });
    await manager.decideApproval(record.id, "approved", "user_1");
    const r = await manager.consumeApproval(record.id, record.nonce, {
      taskId: record.taskId,
      projectId: record.projectId,
      agentSessionId: record.agentSessionId,
      operation: record.operation,
      target: record.target,
      contentSha256: record.contentSha256,
    });
    // A changed or omitted expected target state invalidates the approval.
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain("Expected target state mismatch");
  });

  it("SEC-017: explicit deny cancels the operation", async () => {
    const record = await createApproved();
    const decided = await manager.decideApproval(record.id, "denied", "user_1");
    expect(decided.ok).toBe(true);
    if (decided.ok) {
      expect(decided.record.decision).toBe("denied");
    }
    const consumed = await manager.consumeApproval(record.id, record.nonce, {
      taskId: record.taskId,
      projectId: record.projectId,
      agentSessionId: record.agentSessionId,
      operation: record.operation,
      target: record.target,
    });
    expect(consumed.ok).toBe(false);
  });

  it("SEC-018: expired approval cannot be consumed", async () => {
    const record = await createApproved();
    // Expire the pending approval (simulating timeout before consumption).
    const expired = await manager.expireApproval(record.id);
    expect(expired).toBe(true);
    const r = await manager.consumeApproval(record.id, record.nonce, {
      taskId: record.taskId,
      projectId: record.projectId,
      agentSessionId: record.agentSessionId,
      operation: record.operation,
      target: record.target,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain("not approved");
  });
});
