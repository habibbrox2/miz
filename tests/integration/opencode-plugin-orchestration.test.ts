import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

vi.mock("@opencode/plugin", () => ({ Plugin: { define: (value: unknown) => value } }));
import plugin from "../../.opencode/plugins/made-in-zinjira-task-orchestration.js";
import { TaskOrchestrationStore, defaultOrchestrationStatePath } from "../../src/core/task-orchestration-store.js";

const roots: string[] = [];
function harness() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "made-in-zinjira-opencode-hook-"));
  roots.push(root);
  vi.stubEnv("LOCALAPPDATA", root);
  const hooks = new Map<string, (event: any) => Promise<void> | void>();
  let permission: ((event: any) => Promise<void> | void) | undefined;
  const events: any[] = [];
  let wake: (() => void) | undefined;
  const ctx = {
    location: { directory: root, project: { id: "plugin-project" } },
    session: {
      hook: vi.fn(async (name: string, fn: (event: any) => Promise<void> | void) => {
        hooks.set(name, fn); return { dispose: vi.fn() };
      }),
      prompt: vi.fn(async () => ({ id: "resume-prompt" })),
    },
    permission: {
      hook: vi.fn(async (_name: string, fn: (event: any) => Promise<void> | void) => {
        permission = fn; return { dispose: vi.fn() };
      }),
    },
    event: {
      subscribe: async function* ({ signal }: { signal?: AbortSignal } = {}) {
        while (!signal?.aborted) {
          if (events.length) { yield events.shift(); continue; }
          await new Promise<void>((resolve) => {
            wake = resolve; signal?.addEventListener("abort", () => resolve(), { once: true });
          });
        }
      },
    },
  };
  return {
    ctx, hooks, permission: () => permission!,
    emit: (event: unknown) => { events.push(event); wake?.(); },
    store: new TaskOrchestrationStore({ statePath: defaultOrchestrationStatePath(), defaultLeaseMs: 30_000 }),
  };
}
const context = (model = { providerID: "openai", id: "model-a" }) => ({
  sessionID: "session-a", model, system: [], messages: [], options: {}, agent: "build",
  tools: {
    write: { description: "write", input: {} },
    bash: { description: "terminal", input: {} },
    "made-in-zinjira.queue.resume_ack": { description: "resume", input: {} },
  },
});
const prompt = (text: string, messageID: string) => ({
  sessionID: "session-a", messageID, prompt: { text }, metadata: {}, delivery: "steer",
});

afterEach(() => {
  vi.unstubAllEnvs();
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe("OpenCode persistent orchestration hooks", () => {
  it("queues the first task, claims FIFO, and blocks writes on a model change", async () => {
    const h = harness();
    const dispose = await (plugin as any).setup(h.ctx);
    try {
      const first = prompt("Implement task A", "m1");
      await h.hooks.get("prompt")!(first);
      expect(first.delivery).toBe("queue");
      const queued = await h.store.listQueue({ projectId: "plugin-project" });
      expect(queued).toHaveLength(1);

      const initial = context();
      await h.hooks.get("context")!(initial);
      const lock = await h.store.getLockStatus("plugin-project");
      expect(lock?.taskId).toBe(queued[0].taskId);
      expect(initial.tools.write).toBeDefined();

      const second = prompt("Implement task B", "m2");
      await h.hooks.get("prompt")!(second);
      expect(second.delivery).toBe("queue");
      expect((await h.store.listQueue({ projectId: "plugin-project" })).map((q) => q.sequence)).toEqual([1, 2]);

      const switched = context({ providerID: "anthropic", id: "model-b" });
      await h.hooks.get("context")!(switched);
      const checkpoint = await h.store.getCheckpoint(queued[0].taskId);
      expect(checkpoint?.status).toBe("switch-pending");
      expect(switched.tools.write).toBeUndefined();
      expect(switched.tools["made-in-zinjira.queue.resume_ack"]).toBeDefined();
    } finally {
      await dispose();
    }
  });

  it("automatically pauses a directly claimed task after an execution ends without requeueing it", async () => {
    const h = harness();
    const dispose = await (plugin as any).setup(h.ctx);
    try {
      await new Promise((resolve) => setTimeout(resolve, 0));
      await h.hooks.get("prompt")!(prompt("Recoverable task", "m1"));
      await h.hooks.get("context")!(context());
      const queued = await h.store.listQueue({ projectId: "plugin-project" });

      h.emit({ type: "session.execution.started", data: { sessionID: "session-a" } });
      h.emit({ type: "session.execution.succeeded", data: { sessionID: "session-a" } });
      await new Promise((resolve) => setTimeout(resolve, 100));

      // A directly claimed task has no counted auto-resume attempts, so a
      // succeeded turn does not requeue it: it stays paused with no nudge.
      expect((await h.store.getQueueEntry(queued[0].taskId))?.status).toBe("paused");
      expect(await h.store.getLockStatus("plugin-project")).toBeUndefined();
      expect(h.ctx.session.prompt).not.toHaveBeenCalledWith({
        sessionID: "session-a", text: `/made-in-zinjira-resume ${queued[0].taskId}`,
      });
    } finally {
      await dispose();
    }
  });

  it("automatically starts the next FIFO task after the active task is verified complete", async () => {
    const h = harness();
    const dispose = await (plugin as any).setup(h.ctx);
    try {
      await new Promise((resolve) => setTimeout(resolve, 0));
      await h.hooks.get("prompt")!(prompt("Complete task A", "task-a"));
      await h.hooks.get("context")!(context());
      const first = (await h.store.listQueue({ projectId: "plugin-project" }))[0];
      const firstLock = await h.store.getLockStatus("plugin-project");
      expect(firstLock?.taskId).toBe(first.taskId);

      const secondPrompt = prompt("Run task B next", "task-b");
      secondPrompt.sessionID = "session-b";
      await h.hooks.get("prompt")!(secondPrompt);
      const queued = await h.store.listQueue({ projectId: "plugin-project" });
      expect(queued.map((entry) => entry.status)).toEqual(["active", "queued"]);

      h.emit({ type: "session.execution.started", data: { sessionID: "session-a" } });
      await new Promise((resolve) => setTimeout(resolve, 0));
      await h.store.release({
        projectId: "plugin-project",
        taskId: first.taskId,
        ownerSessionId: "session-a",
        lockToken: firstLock!.token,
        outcome: "completed",
      });
      h.emit({ type: "session.execution.succeeded", data: { sessionID: "session-a" } });
      await new Promise((resolve) => setTimeout(resolve, 100));

      expect(await h.store.getLockStatus("plugin-project")).toBeUndefined();
      expect(h.ctx.session.prompt).toHaveBeenCalledWith({
        sessionID: "session-b", text: `/made-in-zinjira-resume ${queued[1].taskId}`,
      });

      const nextPrompt = prompt(`/made-in-zinjira-resume ${queued[1].taskId}`, "resume-task-b");
      nextPrompt.sessionID = "session-b";
      await h.hooks.get("prompt")!(nextPrompt);
      const nextContext = context();
      nextContext.sessionID = "session-b";
      await h.hooks.get("context")!(nextContext);
      const nextLock = await h.store.getLockStatus("plugin-project");
      expect(nextLock?.taskId).toBe(queued[1].taskId);
      expect((await h.store.getQueueEntry(first.taskId))?.status).toBe("completed");
      expect((await h.store.getQueueEntry(queued[1].taskId))?.status).toBe("active");
    } finally {
      await dispose();
    }
  });

  it("denies a write permission request from a session without the lock", async () => {
    const h = harness();
    const dispose = await (plugin as any).setup(h.ctx);
    try {
      const event = { sessionID: "other-session", action: "write", resources: ["src/app.ts"], effect: "allow" };
      await h.permission()(event);
      expect(event.effect).toBe("deny");
    } finally {
      await dispose();
    }
  });
});
