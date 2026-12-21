import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  OrchestrationStoreError,
  TaskOrchestrationStore,
} from "../../../src/core/task-orchestration-store.js";

const temporaryDirectories: string[] = [];

function createStore(options: {
  now?: () => number;
  isProcessAlive?: (pid: number) => boolean;
} = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "made-in-zinjira-orchestration-"));
  temporaryDirectories.push(directory);
  return new TaskOrchestrationStore({
    statePath: path.join(directory, "orchestration.json"),
    now: options.now,
    isProcessAlive: options.isProcessAlive,
  });
}

function task(taskId: string, projectId = "project-a") {
  return {
    taskId,
    projectId,
    title: `Task ${taskId}`,
    description: `Description ${taskId}`,
  };
}

function checkpointInput(lock: { token: string; ownerSessionId: string }, taskId = "task-1") {
  return {
    taskId,
    projectId: "project-a",
    ownerSessionId: lock.ownerSessionId,
    lockToken: lock.token,
    userRequest: "Implement the requested feature",
    specificationHash: "sha256:spec",
    completedSteps: ["inspect"],
    remainingSteps: ["implement", "verify"],
    nextAction: "Implement the queue scheduler",
    changedFiles: ["src/core/example.ts"],
    git: { branch: "feat/task", head: "abc123" },
    tests: [{ command: "vitest run", result: "passed" as const, summary: "baseline" }],
    knownBlockers: [],
    agent: { kind: "opencode" as const, sessionId: "session-1", model: "test-model" },
  };
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

describe("TaskOrchestrationStore", () => {
  it("assigns monotonically increasing FIFO sequence numbers", async () => {
    const store = createStore();
    const first = await store.enqueue(task("task-1"));
    const second = await store.enqueue(task("task-2"));
    const third = await store.enqueue(task("task-3"));

    expect([first.sequence, second.sequence, third.sequence]).toEqual([1, 2, 3]);
    expect((await store.listQueue()).map((entry) => entry.taskId)).toEqual([
      "task-1",
      "task-2",
      "task-3",
    ]);
  });

  it("prevents two independent store instances from claiming the same project", async () => {
    const firstStore = createStore();
    const secondStore = new TaskOrchestrationStore({ statePath: firstStore.statePath });
    await firstStore.enqueue(task("task-1"));
    await firstStore.enqueue(task("task-2"));

    const [first, second] = await Promise.all([
      firstStore.claimNext({ projectId: "project-a", ownerSessionId: "session-a", ownerPid: 1001 }),
      secondStore.claimNext({ projectId: "project-a", ownerSessionId: "session-b", ownerPid: 1002 }),
    ]);

    expect([first, second].filter(Boolean)).toHaveLength(1);
    expect((await firstStore.listQueue({ projectId: "project-a", status: "active" })).length).toBe(1);
  });

  it("allows independent projects to hold separate execution leases", async () => {
    const store = createStore();
    await store.enqueue(task("task-a", "project-a"));
    await store.enqueue(task("task-b", "project-b"));

    const a = await store.claimNext({ projectId: "project-a", ownerSessionId: "session-a", ownerPid: 1001 });
    const b = await store.claimNext({ projectId: "project-b", ownerSessionId: "session-b", ownerPid: 1002 });

    expect(a?.entry.taskId).toBe("task-a");
    expect(b?.entry.taskId).toBe("task-b");
  });

  it("requires the lease owner and fencing token to renew or release", async () => {
    const store = createStore();
    await store.enqueue(task("task-1"));
    const claim = await store.claimNext({ projectId: "project-a", ownerSessionId: "session-a", ownerPid: 1001, leaseMs: 5_000 });
    expect(claim).toBeDefined();

    await expect(store.heartbeat({
      projectId: "project-a",
      taskId: "task-1",
      ownerSessionId: "another-session",
      lockToken: claim!.lock.token,
    })).rejects.toMatchObject({ code: "LOCK_OWNERSHIP_MISMATCH" });

    await expect(store.release({
      projectId: "project-a",
      taskId: "task-1",
      ownerSessionId: "session-a",
      lockToken: "wrong-token",
      outcome: "completed",
    })).rejects.toMatchObject({ code: "LOCK_OWNERSHIP_MISMATCH" });

    const renewed = await store.heartbeat({
      projectId: "project-a",
      taskId: "task-1",
      ownerSessionId: "session-a",
      lockToken: claim!.lock.token,
    });
    expect(Date.parse(renewed.expiresAt)).toBeGreaterThan(Date.parse(claim!.lock.expiresAt));
  });

  it("reclaims an expired lease only after the owner process is absent", async () => {
    let clock = 100_000;
    const store = createStore({ now: () => clock, isProcessAlive: () => false });
    await store.enqueue(task("task-1"));
    const original = await store.claimNext({
      projectId: "project-a",
      ownerSessionId: "session-a",
      ownerPid: 4242,
      leaseMs: 5_000,
    });
    expect(original).toBeDefined();
    await store.saveCheckpoint(checkpointInput({
      token: original!.lock.token,
      ownerSessionId: "session-a",
    }));

    clock += 6_000;
    await expect(store.recoverExpiredLeases()).resolves.toMatchObject({
      recovered: ["task-1"],
      blocked: [],
    });
    const replacement = await store.claimNext({
      projectId: "project-a",
      ownerSessionId: "session-b",
      ownerPid: 4242,
    });

    expect(replacement?.entry.taskId).toBe("task-1");
    expect(replacement?.lock.token).not.toBe(original!.lock.token);
    await expect(store.heartbeat({
      projectId: "project-a",
      taskId: "task-1",
      ownerSessionId: "session-a",
      lockToken: original!.lock.token,
    })).rejects.toMatchObject({ code: "LOCK_OWNERSHIP_MISMATCH" });
  });

  it("fails closed on an expired lease when the owner PID may still be alive or reused", async () => {
    let clock = 150_000;
    const store = createStore({ now: () => clock, isProcessAlive: (pid) => pid === 4242 });
    await store.enqueue(task("task-1"));
    const claim = await store.claimNext({
      projectId: "project-a", ownerSessionId: "session-a", ownerPid: 4242, leaseMs: 5_000,
    });
    expect(claim).toBeDefined();
    clock += 6_000;

    await expect(store.recoverExpiredLeases()).resolves.toMatchObject({
      recovered: [],
      blocked: [{ projectId: "project-a", taskId: "task-1", ownerPid: 4242 }],
    });
    expect((await store.getLockStatus("project-a"))?.token).toBe(claim!.lock.token);
    await expect(store.claimNext({
      projectId: "project-a", ownerSessionId: "session-b", ownerPid: 4343,
    })).resolves.toBeUndefined();
  });

  it("does not let claimNext steal an expired lease while the owner PID is alive", async () => {
    let clock = 175_000;
    const store = createStore({ now: () => clock, isProcessAlive: (pid) => pid === 4242 });
    await store.enqueue(task("task-1"));
    await store.enqueue(task("task-2"));
    const original = await store.claimNext({
      projectId: "project-a",
      ownerSessionId: "session-a",
      ownerPid: 4242,
      leaseMs: 5_000,
    });
    expect(original).toBeDefined();

    clock += 6_000;
    await expect(store.claimNext({
      projectId: "project-a",
      ownerSessionId: "session-b",
      ownerPid: 4343,
    })).resolves.toBeUndefined();

    expect((await store.getLockStatus("project-a"))?.token).toBe(original!.lock.token);
    expect((await store.getQueueEntry("task-1"))?.status).toBe("active");
    expect((await store.getQueueEntry("task-2"))?.status).toBe("queued");
  });

  it("allows claimNext to reclaim only after the expired owner is confirmed absent", async () => {
    let clock = 185_000;
    const store = createStore({ now: () => clock, isProcessAlive: () => false });
    await store.enqueue(task("task-1"));
    await store.enqueue(task("task-2"));
    const original = await store.claimNext({
      projectId: "project-a",
      ownerSessionId: "session-a",
      ownerPid: 4242,
      leaseMs: 5_000,
    });
    expect(original).toBeDefined();

    clock += 6_000;
    const replacement = await store.claimNext({
      projectId: "project-a",
      ownerSessionId: "session-b",
      ownerPid: 4343,
    });

    expect(replacement?.entry.taskId).toBe("task-2");
    expect(replacement?.lock.token).not.toBe(original!.lock.token);
    await expect(store.heartbeat({
      projectId: "project-a",
      taskId: "task-1",
      ownerSessionId: "session-a",
      lockToken: original!.lock.token,
    })).rejects.toMatchObject({ code: "LOCK_OWNERSHIP_MISMATCH" });
    expect((await store.getQueueEntry("task-1"))?.status).toBe("paused");
  });
  it("pauses interrupted work and allows the next queued task after a dead owner", async () => {
    let clock = 200_000;
    const store = createStore({ now: () => clock, isProcessAlive: () => false });
    await store.enqueue(task("task-1"));
    await store.enqueue(task("task-2"));
    const first = await store.claimNext({
      projectId: "project-a",
      ownerSessionId: "session-a",
      ownerPid: 5001,
      leaseMs: 5_000,
    });
    expect(first?.entry.taskId).toBe("task-1");

    clock += 6_000;
    const second = await store.claimNext({
      projectId: "project-a",
      ownerSessionId: "session-b",
      ownerPid: 5002,
    });

    expect(second?.entry.taskId).toBe("task-2");
    expect(await store.listQueue({ status: "paused" })).toHaveLength(1);
    expect((await store.listQueue({ status: "paused" }))[0].taskId).toBe("task-1");
  });

  it("requires the exact active lease token for explicit cancellation", async () => {
    const store = createStore();
    await store.enqueue(task("task-1"));
    const claim = await store.claimNext({
      projectId: "project-a",
      ownerSessionId: "session-a",
      ownerPid: 9001,
    });
    expect(claim).toBeDefined();

    await expect(store.cancelActiveTask({
      projectId: "project-a",
      taskId: "task-1",
      ownerSessionId: "session-a",
      lockToken: "forged-token",
    })).rejects.toMatchObject({ code: "LOCK_OWNERSHIP_MISMATCH" });

    expect((await store.getQueueEntry("task-1"))?.status).toBe("active");
    const cancelled = await store.cancelActiveTask({
      projectId: "project-a",
      taskId: "task-1",
      ownerSessionId: "session-a",
      lockToken: claim!.lock.token,
    });
    expect(cancelled.status).toBe("cancelled");
    expect(await store.getLockStatus("project-a")).toBeUndefined();
  });

  it("persists and verifies checkpoint integrity", async () => {
    const store = createStore();
    await store.enqueue(task("task-1"));
    const claim = await store.claimNext({ projectId: "project-a", ownerSessionId: "session-1", ownerPid: 6001 });
    const checkpoint = await store.saveCheckpoint(checkpointInput({
      token: claim!.lock.token,
      ownerSessionId: "session-1",
    }));

    expect(checkpoint.integritySha256).toMatch(/^[a-f0-9]{64}$/);
    expect((await store.getCheckpoint("task-1"))?.nextAction).toBe("Implement the queue scheduler");

    const raw = JSON.parse(fs.readFileSync(store.statePath, "utf8"));
    raw.checkpoints["task-1"].nextAction = "tampered";
    fs.writeFileSync(store.statePath, JSON.stringify(raw));
    await expect(store.getCheckpoint("task-1")).rejects.toMatchObject({
      code: "CHECKPOINT_INTEGRITY_FAILED",
    });
  });

  it("requires the replacement worker to acknowledge the exact model-switch checkpoint", async () => {
    const store = createStore();
    await store.enqueue(task("task-1"));
    const claim = await store.claimNext({ projectId: "project-a", ownerSessionId: "session-1", ownerPid: 7001 });
    const checkpoint = await store.prepareModelSwitch(checkpointInput({
      token: claim!.lock.token,
      ownerSessionId: "session-1",
    }));

    await expect(store.acknowledgeResume({
      projectId: "project-a",
      taskId: "task-1",
      ownerSessionId: "session-1",
      lockToken: claim!.lock.token,
      expectedCheckpointHash: "wrong-hash",
    })).rejects.toMatchObject({ code: "CHECKPOINT_MISMATCH" });

    const resumed = await store.acknowledgeResume({
      projectId: "project-a",
      taskId: "task-1",
      ownerSessionId: "session-1",
      lockToken: claim!.lock.token,
      expectedCheckpointHash: checkpoint.integritySha256,
    });
    expect(resumed.status).toBe("active");
    expect(resumed.resumeAcknowledgedAt).toBeTruthy();
  });

  it("requeues only paused tasks and preserves their FIFO sequence", async () => {
    const store = createStore();
    const first = await store.enqueue(task("task-1"));
    await store.enqueue(task("task-2"));
    const claim = await store.claimNext({ projectId: "project-a", ownerSessionId: "session-1", ownerPid: 8001 });
    await store.release({
      projectId: "project-a",
      taskId: "task-1",
      ownerSessionId: "session-1",
      lockToken: claim!.lock.token,
      outcome: "paused",
    });

    const requeued = await store.requeuePaused("task-1");
    expect(requeued.sequence).toBe(first.sequence);
    expect(requeued.status).toBe("queued");
    expect((await store.listQueue()).map((entry) => entry.taskId)).toEqual(["task-1", "task-2"]);
  });

  it("rejects relative state paths and corrupt state instead of resetting it", async () => {
    expect(() => new TaskOrchestrationStore({ statePath: "relative.json" })).toThrow(
      OrchestrationStoreError,
    );
    const store = createStore();
    fs.writeFileSync(store.statePath, "{invalid");
    await expect(store.listQueue()).rejects.toMatchObject({ code: "CORRUPT_STATE" });
  });
});
