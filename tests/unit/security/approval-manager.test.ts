/**
 * Unit tests for the Made in Zinjira approval manager.
 *
 * Covers create, decide, consume (single-use), expire, cancel, binding validation,
 * expiry, and nonce mismatch.
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { SqlPersistence } from "../../../src/core/persistence.js";
import { ApprovalManager } from "../../../src/security/approval-manager.js";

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

function makeInput(overrides: Record<string, unknown> = {}) {
  const now = new Date().toISOString();
  const expiry = new Date(Date.now() + 3600_000).toISOString();
  return {
    userId: "user_1",
    sessionId: "sess_1",
    taskId: "task_1",
    projectId: "proj_1",
    agentSessionId: "asess_1",
    policyVersion: "1.0",
    operation: "file.write" as const,
    target: "F:/Development/Tools/SpecWeft/src/foo.ts",
    arguments: [],
    workingDirectory: "F:/Development/Tools/SpecWeft",
    contentSha256: "sha256:abc",
    expectedTargetState: undefined,
    purpose: "Write foo.ts",
    riskSummary: "low",
    ttlMs: 3600_000,
    createdAt: now,
    expiresAt: expiry,
    ...overrides,
  } as Parameters<ApprovalManager["createApproval"]>[0];
}

describe("approval manager", () => {
  let persistence: SqlPersistence;
  let manager: ApprovalManager;

  beforeEach(async () => {
    ({ persistence, manager } = makeManager());
    await persistence.init();
  });

  afterEach(() => {
    persistence.close();
  });

  it("creates a pending approval", async () => {
    const record = await manager.createApproval(makeInput());
    expect(record.id).toBeDefined();
    expect(record.nonce).toBeDefined();
    expect(record.decision).toBe("pending");
    expect(record.nonce.length).toBeGreaterThan(0);
  });

  it("approves a pending approval", async () => {
    const record = await manager.createApproval(makeInput());
    const result = await manager.decideApproval(record.id, "approved", "user_1");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.record.decision).toBe("approved");
      expect(result.record.decidedBy).toBe("user_1");
    }
  });

  it("denies a pending approval", async () => {
    const record = await manager.createApproval(makeInput());
    const result = await manager.decideApproval(record.id, "denied", "user_1");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.record.decision).toBe("denied");
    }
  });

  it("rejects deciding an already-decided approval", async () => {
    const record = await manager.createApproval(makeInput());
    await manager.decideApproval(record.id, "approved", "user_1");
    const result = await manager.decideApproval(record.id, "denied", "user_1");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain("already");
  });

  it("consumes a single-use approval once", async () => {
    const record = await manager.createApproval(makeInput());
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
    if (!second.ok) expect(second.reason).toContain("not approved");
  });

  it("rejects nonce mismatch on consume", async () => {
    const record = await manager.createApproval(makeInput());
    await manager.decideApproval(record.id, "approved", "user_1");
    const result = await manager.consumeApproval(record.id, "wrong-nonce", {
      taskId: record.taskId,
      projectId: record.projectId,
      agentSessionId: record.agentSessionId,
      operation: record.operation,
      target: record.target,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain("Nonce mismatch");
  });

  it("rejects content hash mismatch on consume", async () => {
    const record = await manager.createApproval(makeInput({ contentSha256: "sha256:expected" }));
    await manager.decideApproval(record.id, "approved", "user_1");
    const result = await manager.consumeApproval(record.id, record.nonce, {
      taskId: record.taskId,
      projectId: record.projectId,
      agentSessionId: record.agentSessionId,
      operation: record.operation,
      target: record.target,
      contentSha256: "sha256:different",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain("Content hash mismatch");
  });

  it("rejects target mismatch on consume", async () => {
    const record = await manager.createApproval(makeInput());
    await manager.decideApproval(record.id, "approved", "user_1");
    const result = await manager.consumeApproval(record.id, record.nonce, {
      taskId: record.taskId,
      projectId: record.projectId,
      agentSessionId: record.agentSessionId,
      operation: record.operation,
      target: "F:/different/path.ts",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain("Target mismatch");
  });

  it("expires a pending approval", async () => {
    const record = await manager.createApproval(makeInput());
    const expired = await manager.expireApproval(record.id);
    expect(expired).toBe(true);
    const got = manager.getApproval(record.id);
    expect(got?.decision).toBe("expired");
  });

  it("cancels a pending approval", async () => {
    const record = await manager.createApproval(makeInput());
    const cancelled = await manager.cancelApproval(record.id);
    expect(cancelled).toBe(true);
    const got = manager.getApproval(record.id);
    expect(got?.decision).toBe("cancelled");
  });

  it("rejects consuming an expired approval", async () => {
    const record = await manager.createApproval(makeInput());
    await manager.expireApproval(record.id);
    const result = await manager.consumeApproval(record.id, record.nonce, {
      taskId: record.taskId,
      projectId: record.projectId,
      agentSessionId: record.agentSessionId,
      operation: record.operation,
      target: record.target,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain("expired");
  });

  it("lists pending approvals for a task", async () => {
    await manager.createApproval(makeInput());
    await manager.createApproval(makeInput({ id: "appr_2", nonce: "nonce_2" } as any));
    const pending = manager.listPendingApprovals("task_1");
    expect(pending.length).toBe(2);
  });
});
