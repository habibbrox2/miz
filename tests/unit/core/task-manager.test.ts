/**
 * Unit tests for the Made in Zinjira task manager.
 *
 * Covers task creation, state transitions, invalid-transition rejection,
 * cancellation, failure, planner-invocation limits, and blueprint attachment.
 */

import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SqlPersistence } from "../../../src/core/persistence.js";
import { TaskOrchestrationStore } from "../../../src/core/task-orchestration-store.js";
import { EventHandler } from "../../../src/core/event-handler.js";
import { TaskManager } from "../../../src/core/task-manager.js";

function makeManager() {
  const persistence = new SqlPersistence();
  const events = new EventHandler();
  return { persistence, events, manager: new TaskManager({ persistence, events }) };
}

describe("task manager", () => {
  let manager: TaskManager;

  beforeEach(async () => {
    const m = makeManager();
    await m.persistence.init();
    manager = m.manager;
  });

  it("creates a task in CREATED state", async () => {
    const task = await manager.createTask({
      projectId: "proj_1",
      title: "Implement feature",
      description: "Do the thing",
      classification: "medium",
    });
    expect(task.id).toBeDefined();
    expect(task.status).toBe("CREATED");
    expect(task.classification).toBe("medium");
    expect(task.plannerInvocations).toBe(0);
    const got = manager.getTask(task.id);
    expect(got?.id).toBe(task.id);
  });

  it("transitions through the happy path to COMPLETED", async () => {
    const task = await manager.createTask({
      projectId: "proj_1",
      title: "T",
      description: "D",
    });

    const path: string[] = [
      "ANALYZING",
      "BLUEPRINT_PENDING",
      "BLUEPRINT_APPROVED",
      "WORKSPACE_READY",
      "IMPLEMENTATION_PENDING",
      "IMPLEMENTING",
      "VERIFICATION_PENDING",
      "VERIFYING",
      "REVIEW_PENDING",
      "COMPLETED",
    ];
    let current = task;
    for (const next of path) {
      const r = await manager.transitionTask(current.id, next as any);
      expect(r.ok).toBe(true);
      if (!r.ok) break;
      current = r.task;
    }
    expect(current.status).toBe("COMPLETED");
  });

  it("marks an active task CANCELLED only with the current execution fencing token", async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "made-in-zinjira-task-manager-cancel-"));
    try {
      const persistence = new SqlPersistence();
      await persistence.init();
      const events = new EventHandler();
      const store = new TaskOrchestrationStore({
        statePath: path.join(directory, "orchestration.json"),
        isProcessAlive: () => false,
      });
      const activeManager = new TaskManager({ persistence, events, orchestrationStore: store });
      const task = await activeManager.createTask({
        projectId: "proj_active_cancel",
        title: "Cancel active task",
        description: "Must validate owner token",
      });
      const claim = await store.claimNext({
        projectId: task.projectId,
        ownerSessionId: "session-owner",
        ownerPid: process.pid,
      });
      expect(claim?.entry.taskId).toBe(task.id);

      await expect(activeManager.cancelActiveTask(task.id, {
        ownerSessionId: "session-owner",
        lockToken: "forged-token",
      })).rejects.toMatchObject({ code: "LOCK_OWNERSHIP_MISMATCH" });
      expect(activeManager.getTask(task.id)?.status).toBe("CREATED");

      await expect(activeManager.cancelActiveTask(task.id, {
        ownerSessionId: "session-owner",
        lockToken: claim!.lock.token,
      })).resolves.toBe(true);
      expect(activeManager.getTask(task.id)?.status).toBe("CANCELLED");
      expect((await store.getQueueEntry(task.id))?.status).toBe("cancelled");
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it("rejects invalid transitions", async () => {
    const task = await manager.createTask({
      projectId: "proj_1",
      title: "T",
      description: "D",
    });
    // CREATED -> IMPLEMENTING skips states
    const r = await manager.transitionTask(task.id, "IMPLEMENTING");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain("Invalid transition");
  });

  it("rejects transitions from terminal states", async () => {
    const task = await manager.createTask({
      projectId: "proj_1",
      title: "T",
      description: "D",
    });
    await manager.transitionTask(task.id, "ANALYZING");
    await manager.transitionTask(task.id, "BLUEPRINT_PENDING");
    await manager.transitionTask(task.id, "BLUEPRINT_APPROVED");
    await manager.transitionTask(task.id, "WORKSPACE_READY");
    await manager.transitionTask(task.id, "IMPLEMENTATION_PENDING");
    await manager.transitionTask(task.id, "IMPLEMENTING");
    await manager.transitionTask(task.id, "VERIFICATION_PENDING");
    await manager.transitionTask(task.id, "VERIFYING");
    await manager.transitionTask(task.id, "REVIEW_PENDING");
    await manager.transitionTask(task.id, "COMPLETED");

    const r = await manager.transitionTask(task.id, "CREATED");
    expect(r.ok).toBe(false);
  });

  it("cancels a non-terminal task", async () => {
    const task = await manager.createTask({
      projectId: "proj_1",
      title: "T",
      description: "D",
    });
    const ok = await manager.cancelTask(task.id, "user cancelled");
    expect(ok).toBe(true);
    const got = manager.getTask(task.id);
    expect(got?.status).toBe("CANCELLED");
    expect(got?.error).toBe("user cancelled");
  });

  it("cannot cancel a terminal task", async () => {
    const task = await manager.createTask({
      projectId: "proj_1",
      title: "T",
      description: "D",
    });
    await manager.transitionTask(task.id, "ANALYZING");
    await manager.transitionTask(task.id, "BLUEPRINT_PENDING");
    await manager.transitionTask(task.id, "BLUEPRINT_APPROVED");
    await manager.transitionTask(task.id, "WORKSPACE_READY");
    await manager.transitionTask(task.id, "IMPLEMENTATION_PENDING");
    await manager.transitionTask(task.id, "IMPLEMENTING");
    await manager.transitionTask(task.id, "VERIFICATION_PENDING");
    await manager.transitionTask(task.id, "VERIFYING");
    await manager.transitionTask(task.id, "REVIEW_PENDING");
    await manager.transitionTask(task.id, "COMPLETED");

    const ok = await manager.cancelTask(task.id);
    expect(ok).toBe(false);
  });

  it("fails a task with an error", async () => {
    const task = await manager.createTask({
      projectId: "proj_1",
      title: "T",
      description: "D",
    });
    const ok = await manager.failTask(task.id, "boom");
    expect(ok).toBe(true);
    const got = manager.getTask(task.id);
    expect(got?.status).toBe("FAILED");
    expect(got?.error).toBe("boom");
  });

  it("attaches a blueprint content hash", async () => {
    const task = await manager.createTask({
      projectId: "proj_1",
      title: "T",
      description: "D",
    });
    const ok = await manager.attachBlueprint(task.id, "1.0.0", "sha256:abc");
    expect(ok).toBe(true);
    const got = manager.getTask(task.id);
    expect(got?.blueprintHash).toBe("sha256:abc");
  });

  it("enforces planner invocation limit of 1", async () => {
    const task = await manager.createTask({
      projectId: "proj_1",
      title: "T",
      description: "D",
    });
    expect(manager.recordPlannerInvocation(task.id)).toBe(true);
    expect(manager.recordPlannerInvocation(task.id)).toBe(false);
  });

  it("lists tasks filtered by status", async () => {
    await manager.createTask({
      projectId: "proj_1",
      title: "T1",
      description: "D",
    });
    const t2 = await manager.createTask({
      projectId: "proj_1",
      title: "T2",
      description: "D",
    });
    await manager.transitionTask(t2.id, "ANALYZING");

    const created = manager.listTasks({ status: "CREATED" });
    expect(created.length).toBe(1);
    const analysing = manager.listTasks({ status: "ANALYZING" });
    expect(analysing.length).toBe(1);
  });

  it("returns undefined for unknown task", () => {
    expect(manager.getTask("nope")).toBeUndefined();
  });
});
