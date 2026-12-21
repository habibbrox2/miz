/**
 * Unit tests for the Made in Zinjira OpenCode MCP integration.
 *
 * Covers task create/get/list/cancel, approval list/decide, git read-only/write,
 * and isolation probe through the MCP tool dispatch surface.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { SqlPersistence } from "../../../src/core/persistence.js";
import { EventHandler } from "../../../src/core/event-handler.js";
import { TaskManager } from "../../../src/core/task-manager.js";
import { GitService } from "../../../src/core/git-service.js";
import { ApprovalManager } from "../../../src/security/approval-manager.js";
import { PolicyEngine } from "../../../src/security/policy-engine.js";
import { OpencodeIntegration } from "../../../src/mcp/opencode-integration.js";
import { TaskOrchestrationStore } from "../../../src/core/task-orchestration-store.js";

function makeIntegration() {
  const stateDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "made-in-zinjira-mcp-test-"));
  const orchestrationStore = new TaskOrchestrationStore({
    statePath: path.join(stateDirectory, "orchestration.json"),
  });
  const persistence = new SqlPersistence();
  const events = new EventHandler();
  const taskManager = new TaskManager({ persistence, events, orchestrationStore });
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
    orchestrationStore,
  });
  return { persistence, integration, policyEngine, orchestrationStore, stateDirectory };
}

describe("OpenCode MCP integration", () => {
  let persistence: SqlPersistence;
  let integration: OpencodeIntegration;
  let stateDirectory: string;

  beforeEach(async () => {
    const m = makeIntegration();
    persistence = m.persistence;
    integration = m.integration;
    stateDirectory = m.stateDirectory;
    await persistence.init();
  });

  afterEach(() => {
    persistence.close();
    fs.rmSync(stateDirectory, { recursive: true, force: true });
  });

  it("exposes the expected MCP tools", () => {
    const tools = integration.getTools();
    const names = tools.map((t) => t.name);
    expect(names).toContain("made-in-zinjira.create_task");
    expect(names).toContain("made-in-zinjira.get_task");
    expect(names).toContain("made-in-zinjira.list_tasks");
    expect(names).toContain("made-in-zinjira.transition_task");
    expect(names).toContain("made-in-zinjira.queue.list");
    expect(names).toContain("made-in-zinjira.queue.claim_next");
    expect(names).toContain("made-in-zinjira.queue.heartbeat");
    expect(names).toContain("made-in-zinjira.queue.release");
    expect(names).toContain("made-in-zinjira.queue.checkpoint");
    expect(names).toContain("made-in-zinjira.queue.prepare_model_switch");
    expect(names).toContain("made-in-zinjira.queue.resume_ack");
    expect(names).toContain("made-in-zinjira.queue.lock_status");
    expect(names).toContain("made-in-zinjira.queue.recover");
    expect(names).toContain("made-in-zinjira.queue.requeue");
    expect(names).toContain("made-in-zinjira.queue.cancel_active");
    expect(names).toContain("made-in-zinjira.cancel_task");
    expect(names).toContain("made-in-zinjira.list_approvals");
    expect(names).toContain("made-in-zinjira.decide_approval");
    expect(names).toContain("made-in-zinjira.probe_isolation");
    expect(names).toContain("made-in-zinjira.git.status");
    expect(names).toContain("made-in-zinjira.git.diff");
    expect(names).toContain("made-in-zinjira.git.log");
    expect(names).toContain("made-in-zinjira.git.branch");
    expect(names).toContain("made-in-zinjira.git.request_commit");
    expect(names).toContain("made-in-zinjira.git.request_push");
    expect(names).toContain("made-in-zinjira.git.request_merge");
    expect(names).toContain("made-in-zinjira.git.execute");
  });

  it("keeps legacy specweft.* tool names as working aliases", async () => {
    const names = integration.getTools().map((t) => t.name);
    expect(names).toContain("specweft.create_task");
    expect(names).toContain("specweft.queue.claim_next");

    const created = await integration.callTool("specweft.create_task", {
      projectId: "proj_legacy_alias",
      title: "Legacy alias task",
      description: "Created through the legacy tool name",
    });
    expect(created.ok).toBe(true);
    const taskId = (created.data as { taskId: string }).taskId;

    const got = await integration.callTool("specweft.get_task", { taskId });
    expect(got.ok).toBe(true);
  });

  it("creates and gets a task", async () => {
    const created = await integration.callTool("made-in-zinjira.create_task", {
      projectId: "proj_1",
      title: "Implement feature",
      description: "Do the thing",
      classification: "medium",
    });
    expect(created.ok).toBe(true);
    const taskId = (created.data as { taskId: string }).taskId;

    const got = await integration.callTool("made-in-zinjira.get_task", { taskId });
    expect(got.ok).toBe(true);
    expect((got.data as { status: string }).status).toBe("CREATED");
  });

  it("requires a project execution lock before implementation can start", async () => {
    const created = await integration.callTool("made-in-zinjira.create_task", {
      projectId: "proj-lock-required",
      title: "Locked implementation",
      description: "Must not start without the project lock",
    });
    const taskId = (created.data as { taskId: string }).taskId;
    const transition = await integration.callTool("made-in-zinjira.transition_task", {
      taskId,
      nextStatus: "IMPLEMENTING",
    });
    expect(transition.ok).toBe(false);
    expect(transition.error).toContain("execution lock");
  });

  it("adds new tasks to the persistent FIFO queue", async () => {
    const created = await integration.callTool("made-in-zinjira.create_task", {
      projectId: "proj-queue",
      title: "Queued task",
      description: "Wait until the active task completes",
    });
    const taskId = (created.data as { taskId: string }).taskId;
    const listed = await integration.callTool("made-in-zinjira.queue.list", { projectId: "proj-queue" });
    expect(listed.ok).toBe(true);
    expect((listed.data as Array<{ taskId: string; status: string }>)).toEqual([
      expect.objectContaining({ taskId, status: "queued" }),
    ]);
  });

  it("claims FIFO work, checkpoints before a model switch, and requires resume acknowledgement", async () => {
    const created = await integration.callTool("made-in-zinjira.create_task", {
      projectId: "proj-switch",
      title: "Switch-safe task",
      description: "Do not restart this task when the model changes",
    });
    const taskId = (created.data as { taskId: string }).taskId;
    const claimed = await integration.callTool("made-in-zinjira.queue.claim_next", {
      projectId: "proj-switch",
      ownerSessionId: "session-switch",
    });
    const { lock } = claimed.data as { lock: { token: string } };
    expect(lock.token).toBeTruthy();

    const competingClaim = await integration.callTool("made-in-zinjira.queue.claim_next", {
      projectId: "proj-switch",
      ownerSessionId: "session-other",
    });
    expect((competingClaim.data as { claimed: boolean }).claimed).toBe(false);

    const prepared = await integration.callTool("made-in-zinjira.queue.prepare_model_switch", {
      taskId,
      projectId: "proj-switch",
      ownerSessionId: "session-switch",
      lockToken: lock.token,
      userRequest: "Implement the feature",
      completedSteps: ["inspect"],
      remainingSteps: ["implement", "verify"],
      nextAction: "Implement the next remaining step",
      changedFiles: [],
      git: { branch: "feature", head: "abc123" },
      tests: [],
      knownBlockers: [],
      agent: { kind: "opencode", sessionId: "session-switch", model: "model-a" },
    });
    const checkpoint = (prepared.data as { checkpoint: { integritySha256: string; status: string } }).checkpoint;
    expect(checkpoint.status).toBe("switch-pending");

    const acknowledged = await integration.callTool("made-in-zinjira.queue.resume_ack", {
      projectId: "proj-switch",
      taskId,
      ownerSessionId: "session-switch",
      lockToken: lock.token,
      expectedCheckpointHash: checkpoint.integritySha256,
    });
    expect(acknowledged.ok).toBe(true);
    expect((acknowledged.data as { status: string }).status).toBe("active");

    for (const nextStatus of [
      "ANALYZING",
      "BLUEPRINT_PENDING",
      "BLUEPRINT_APPROVED",
      "WORKSPACE_READY",
      "IMPLEMENTATION_PENDING",
      "IMPLEMENTING",
      "VERIFICATION_PENDING",
      "VERIFYING",
      "REVIEW_PENDING",
    ]) {
      const transitioned = await integration.callTool("made-in-zinjira.transition_task", {
        taskId,
        nextStatus,
        ...(nextStatus === "IMPLEMENTING" ? {
          ownerSessionId: "session-switch",
          lockToken: lock.token,
        } : {}),
      });
      expect(transitioned.ok).toBe(true);
    }

    const released = await integration.callTool("made-in-zinjira.queue.release", {
      projectId: "proj-switch",
      taskId,
      ownerSessionId: "session-switch",
      lockToken: lock.token,
      outcome: "completed",
    });
    expect(released.ok).toBe(true);
  });

  it("does not allow an active task to be cancelled through the queued-task cancellation path", async () => {
    const created = await integration.callTool("made-in-zinjira.create_task", {
      projectId: "proj-active-cancel",
      title: "Protected active task",
      description: "Active task cancellation must not be implicit",
    });
    const taskId = (created.data as { taskId: string }).taskId;
    await integration.callTool("made-in-zinjira.queue.claim_next", {
      projectId: "proj-active-cancel",
      ownerSessionId: "session-active",
    });

    const cancelled = await integration.callTool("made-in-zinjira.cancel_task", { taskId, reason: "test" });
    expect(cancelled.ok).toBe(false);
    expect(cancelled.error).toContain("explicit cancellation");
    expect((await integration.callTool("made-in-zinjira.queue.list", { projectId: "proj-active-cancel" })).data)
      .toEqual([expect.objectContaining({ taskId, status: "active" })]);
  });

  it("requires the active owner session and fencing token to cancel an active task", async () => {
    const created = await integration.callTool("made-in-zinjira.create_task", {
      projectId: "proj-explicit-cancel",
      title: "Explicitly cancellable task",
      description: "Cancellation must prove lock ownership",
    });
    const taskId = (created.data as { taskId: string }).taskId;
    const claimed = await integration.callTool("made-in-zinjira.queue.claim_next", {
      projectId: "proj-explicit-cancel",
      ownerSessionId: "session-owner",
    });
    const { lock } = claimed.data as { lock: { token: string } };

    const forged = await integration.callTool("made-in-zinjira.queue.cancel_active", {
      projectId: "proj-explicit-cancel",
      taskId,
      ownerSessionId: "session-owner",
      lockToken: "forged-token",
    });
    expect(forged.ok).toBe(false);

    const cancelled = await integration.callTool("made-in-zinjira.queue.cancel_active", {
      projectId: "proj-explicit-cancel",
      taskId,
      ownerSessionId: "session-owner",
      lockToken: lock.token,
    });
    expect(cancelled.ok).toBe(true);
    expect((await integration.callTool("made-in-zinjira.queue.list", {
      projectId: "proj-explicit-cancel",
    })).data).toEqual([expect.objectContaining({ taskId, status: "cancelled" })]);
  });

  it("rejects checkpoint writes from a session that does not own the lock", async () => {
    const created = await integration.callTool("made-in-zinjira.create_task", {
      projectId: "proj-owner",
      title: "Owner-bound task",
      description: "Checkpoint requires the lock owner",
    });
    const taskId = (created.data as { taskId: string }).taskId;
    const claimed = await integration.callTool("made-in-zinjira.queue.claim_next", {
      projectId: "proj-owner",
      ownerSessionId: "session-owner",
    });
    const { lock } = claimed.data as { lock: { token: string } };

    const result = await integration.callTool("made-in-zinjira.queue.checkpoint", {
      taskId,
      projectId: "proj-owner",
      ownerSessionId: "session-intruder",
      lockToken: lock.token,
      userRequest: "request",
      completedSteps: [],
      remainingSteps: ["finish"],
      nextAction: "finish",
      changedFiles: [],
      git: {},
      tests: [],
      knownBlockers: [],
      agent: {},
    });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("ownership");
  });

  it("lists tasks", async () => {
    await integration.callTool("made-in-zinjira.create_task", {
      projectId: "proj_1",
      title: "T1",
      description: "D",
    });
    const listed = await integration.callTool("made-in-zinjira.list_tasks", {});
    expect(listed.ok).toBe(true);
    expect((listed.data as unknown[]).length).toBeGreaterThan(0);
  });

  it("cancels a task", async () => {
    const created = await integration.callTool("made-in-zinjira.create_task", {
      projectId: "proj_1",
      title: "T",
      description: "D",
    });
    const taskId = (created.data as { taskId: string }).taskId;
    const cancelled = await integration.callTool("made-in-zinjira.cancel_task", { taskId });
    expect(cancelled.ok).toBe(true);
  });

  it("rejects unknown tools", async () => {
    const result = await integration.callTool("made-in-zinjira.nonexistent", {});
    expect(result.ok).toBe(false);
  });

  it("runs the isolation probe", async () => {
    const result = await integration.callTool("made-in-zinjira.probe_isolation", {});
    expect(result.ok).toBe(true);
    expect((result.data as { summary: { total: number } }).summary.total).toBeGreaterThan(0);
  });

  it("git status runs read-only", async () => {
    const result = await integration.callTool("made-in-zinjira.git.status", {
      cwd: process.cwd(),
    });
    expect(result.ok).toBe(true);
    expect((result.data as { exitCode: number }).exitCode).toBe(0);
  });

  it("git diff runs read-only", async () => {
    const result = await integration.callTool("made-in-zinjira.git.diff", {
      cwd: process.cwd(),
    });
    expect(result.ok).toBe(true);
    expect((result.data as { exitCode: number }).exitCode).toBe(0);
  });

  it("git log runs read-only", async () => {
    const result = await integration.callTool("made-in-zinjira.git.log", {
      cwd: process.cwd(),
    });
    expect(result.ok).toBe(true);
    expect((result.data as { exitCode: number }).exitCode).toBe(0);
  });

  it("git branch runs read-only", async () => {
    const result = await integration.callTool("made-in-zinjira.git.branch", {
      cwd: process.cwd(),
    });
    expect(result.ok).toBe(true);
    expect((result.data as { exitCode: number }).exitCode).toBe(0);
  });

  it("git request_commit creates a pending approval", async () => {
    const result = await integration.callTool("made-in-zinjira.git.request_commit", {
      cwd: process.cwd(),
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
    const result = await integration.callTool("made-in-zinjira.git.request_push", {
      cwd: process.cwd(),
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
    const result = await integration.callTool("made-in-zinjira.git.request_merge", {
      cwd: process.cwd(),
      branch: "feature",
      taskId: "task_1",
      userId: "user_1",
      sessionId: "sess_1",
    });
    expect(result.ok).toBe(true);
    expect((result.data as { approvalId: string }).approvalId).toBeDefined();
  });

  it("git execute rejects unapproved operation", async () => {
    const result = await integration.callTool("made-in-zinjira.git.execute", {
      approvalId: "nonexistent",
      nonce: "nonce",
      operation: "commit",
      cwd: process.cwd(),
    });
    expect(result.ok).toBe(false);
  });

  it("git execute commits an approved operation once", async () => {
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), "made-in-zinjira-git-commit-"));
    try {
      execFileSync("git", ["init"], { cwd: repo });
      execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: repo });
      execFileSync("git", ["config", "user.name", "Test User"], { cwd: repo });
      fs.writeFileSync(path.join(repo, "file.txt"), "hello");
      execFileSync("git", ["add", "file.txt"], { cwd: repo });

      const request = await integration.callTool("made-in-zinjira.git.request_commit", {
        cwd: repo,
        message: "approved commit",
        taskId: "task_1",
        userId: "user_1",
        sessionId: "sess_1",
      });
      expect(request.ok).toBe(true);
      const approvalId = (request.data as { approvalId: string }).approvalId;
      const nonce = (request.data as { nonce: string }).nonce;

      const approved = await integration.callTool("made-in-zinjira.decide_approval", {
        approvalId,
        decision: "approved",
        decidedBy: "user_1",
      });
      expect(approved.ok).toBe(true);

      const executed = await integration.callTool("made-in-zinjira.git.execute", {
        approvalId,
        nonce,
        operation: "commit",
        cwd: repo,
      });
      expect(executed.ok).toBe(true);
      const log = execFileSync("git", ["log", "--oneline"], { cwd: repo, encoding: "utf8" });
      expect(log).toContain("approved commit");

      const replay = await integration.callTool("made-in-zinjira.git.execute", {
        approvalId,
        nonce,
        operation: "commit",
        cwd: repo,
      });
      expect(replay.ok).toBe(false);
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  it("git execute merges an approved branch", async () => {
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), "made-in-zinjira-git-merge-"));
    try {
      execFileSync("git", ["init"], { cwd: repo });
      execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: repo });
      execFileSync("git", ["config", "user.name", "Test User"], { cwd: repo });
      fs.writeFileSync(path.join(repo, "base.txt"), "base");
      execFileSync("git", ["add", "base.txt"], { cwd: repo });
      execFileSync("git", ["commit", "-m", "initial"], { cwd: repo });
      execFileSync("git", ["checkout", "-b", "feature"], { cwd: repo });
      fs.writeFileSync(path.join(repo, "feature.txt"), "feature");
      execFileSync("git", ["add", "feature.txt"], { cwd: repo });
      execFileSync("git", ["commit", "-m", "feature work"], { cwd: repo });
      execFileSync("git", ["checkout", "master"], { cwd: repo });

      const request = await integration.callTool("made-in-zinjira.git.request_merge", {
        cwd: repo,
        branch: "feature",
        taskId: "task_1",
        userId: "user_1",
        sessionId: "sess_1",
      });
      expect(request.ok).toBe(true);
      const approvalId = (request.data as { approvalId: string }).approvalId;
      const nonce = (request.data as { nonce: string }).nonce;

      const approved = await integration.callTool("made-in-zinjira.decide_approval", {
        approvalId,
        decision: "approved",
        decidedBy: "user_1",
      });
      expect(approved.ok).toBe(true);

      const executed = await integration.callTool("made-in-zinjira.git.execute", {
        approvalId,
        nonce,
        operation: "merge",
        cwd: repo,
      });
      expect(executed.ok).toBe(true);
      const log = execFileSync("git", ["log", "--oneline"], { cwd: repo, encoding: "utf8" });
      expect(log).toContain("feature work");
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });
});
