/**
 * Unit tests for the SpecWeft OpenCode MCP integration.
 *
 * Covers task create/get/list/cancel, approval list/decide, git read-only/write,
 * and isolation probe through the MCP tool dispatch surface.
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { SqlPersistence } from "../../../src/core/persistence.js";
import { EventHandler } from "../../../src/core/event-handler.js";
import { TaskManager } from "../../../src/core/task-manager.js";
import { GitService } from "../../../src/core/git-service.js";
import { ApprovalManager } from "../../../src/security/approval-manager.js";
import { PolicyEngine } from "../../../src/security/policy-engine.js";
import { OpencodeIntegration } from "../../../src/mcp/opencode-integration.js";

function makeIntegration() {
  const persistence = new SqlPersistence();
  const events = new EventHandler();
  const taskManager = new TaskManager({ persistence, events });
  const gitService = new GitService();
  const approvalManager = new ApprovalManager({
    persistence,
    policyVersion: "1.0",
    defaultTtlMs: 3600_000,
  });
  const policyEngine = new PolicyEngine({
    defaultDecision: "DENY",
    projectAllowlist: [],
    excludedPaths: [],
    operationRules: [],
    commandPolicies: [],
    agentPermissions: [],
    sessionExpiryMs: 3600_000,
  });
  const integration = new OpencodeIntegration({
    taskManager,
    gitService,
    approvalManager,
  });
  return { persistence, integration, policyEngine };
}

describe("OpenCode MCP integration", () => {
  let persistence: SqlPersistence;
  let integration: OpencodeIntegration;

  beforeEach(async () => {
    const m = makeIntegration();
    persistence = m.persistence;
    integration = m.integration;
    await persistence.init();
  });

  afterEach(() => {
    persistence.close();
  });

  it("exposes the expected MCP tools", () => {
    const tools = integration.getTools();
    const names = tools.map((t) => t.name);
    expect(names).toContain("specweft.create_task");
    expect(names).toContain("specweft.get_task");
    expect(names).toContain("specweft.list_tasks");
    expect(names).toContain("specweft.cancel_task");
    expect(names).toContain("specweft.list_approvals");
    expect(names).toContain("specweft.decide_approval");
    expect(names).toContain("specweft.probe_isolation");
    expect(names).toContain("specweft.git.status");
    expect(names).toContain("specweft.git.diff");
    expect(names).toContain("specweft.git.log");
    expect(names).toContain("specweft.git.branch");
    expect(names).toContain("specweft.git.request_commit");
    expect(names).toContain("specweft.git.request_push");
    expect(names).toContain("specweft.git.request_merge");
    expect(names).toContain("specweft.git.execute");
  });

  it("creates and gets a task", async () => {
    const created = await integration.callTool("specweft.create_task", {
      projectId: "proj_1",
      title: "Implement feature",
      description: "Do the thing",
      classification: "medium",
    });
    expect(created.ok).toBe(true);
    const taskId = (created.data as { taskId: string }).taskId;

    const got = await integration.callTool("specweft.get_task", { taskId });
    expect(got.ok).toBe(true);
    expect((got.data as { status: string }).status).toBe("CREATED");
  });

  it("lists tasks", async () => {
    await integration.callTool("specweft.create_task", {
      projectId: "proj_1",
      title: "T1",
      description: "D",
    });
    const listed = await integration.callTool("specweft.list_tasks", {});
    expect(listed.ok).toBe(true);
    expect((listed.data as unknown[]).length).toBeGreaterThan(0);
  });

  it("cancels a task", async () => {
    const created = await integration.callTool("specweft.create_task", {
      projectId: "proj_1",
      title: "T",
      description: "D",
    });
    const taskId = (created.data as { taskId: string }).taskId;
    const cancelled = await integration.callTool("specweft.cancel_task", { taskId });
    expect(cancelled.ok).toBe(true);
  });

  it("rejects unknown tools", async () => {
    const result = await integration.callTool("specweft.nonexistent", {});
    expect(result.ok).toBe(false);
  });

  it("runs the isolation probe", async () => {
    const result = await integration.callTool("specweft.probe_isolation", {});
    expect(result.ok).toBe(true);
    expect((result.data as { summary: { total: number } }).summary.total).toBeGreaterThan(0);
  });

  it("git status runs read-only", async () => {
    const result = await integration.callTool("specweft.git.status", {
      cwd: "F:/Development/Tools/SpecWeft",
    });
    expect(result.ok).toBe(true);
    expect((result.data as { exitCode: number }).exitCode).toBe(0);
  });

  it("git diff runs read-only", async () => {
    const result = await integration.callTool("specweft.git.diff", {
      cwd: "F:/Development/Tools/SpecWeft",
    });
    expect(result.ok).toBe(true);
    expect((result.data as { exitCode: number }).exitCode).toBe(0);
  });

  it("git log runs read-only", async () => {
    const result = await integration.callTool("specweft.git.log", {
      cwd: "F:/Development/Tools/SpecWeft",
    });
    expect(result.ok).toBe(true);
    expect((result.data as { exitCode: number }).exitCode).toBe(0);
  });

  it("git branch runs read-only", async () => {
    const result = await integration.callTool("specweft.git.branch", {
      cwd: "F:/Development/Tools/SpecWeft",
    });
    expect(result.ok).toBe(true);
    expect((result.data as { exitCode: number }).exitCode).toBe(0);
  });

  it("git request_commit creates a pending approval", async () => {
    const result = await integration.callTool("specweft.git.request_commit", {
      cwd: "F:/Development/Tools/SpecWeft",
      message: "Add feature",
      taskId: "task_1",
      userId: "user_1",
      sessionId: "sess_1",
    });
    expect(result.ok).toBe(true);
    expect((result.data as { approvalId: string }).approvalId).toBeDefined();
    expect((result.data as { nonce: string }).nonce).toBeDefined();
    expect((result.data as { decision: string }).decision).toBe("pending");
  });

  it("git request_push creates a pending approval", async () => {
    const result = await integration.callTool("specweft.git.request_push", {
      cwd: "F:/Development/Tools/SpecWeft",
      remote: "origin",
      branch: "main",
      taskId: "task_1",
      userId: "user_1",
      sessionId: "sess_1",
    });
    expect(result.ok).toBe(true);
    expect((result.data as { approvalId: string }).approvalId).toBeDefined();
  });

  it("git request_merge creates a pending approval", async () => {
    const result = await integration.callTool("specweft.git.request_merge", {
      cwd: "F:/Development/Tools/SpecWeft",
      branch: "feature",
      taskId: "task_1",
      userId: "user_1",
      sessionId: "sess_1",
    });
    expect(result.ok).toBe(true);
    expect((result.data as { approvalId: string }).approvalId).toBeDefined();
  });

  it("git execute rejects unapproved operation", async () => {
    const result = await integration.callTool("specweft.git.execute", {
      approvalId: "nonexistent",
      nonce: "nonce",
      operation: "commit",
      cwd: "F:/Development/Tools/SpecWeft",
    });
    expect(result.ok).toBe(false);
  });
});
