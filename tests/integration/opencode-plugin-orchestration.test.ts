import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

vi.mock("@opencode/plugin", () => ({ Plugin: { define: (value: unknown) => value } }));
import plugin from "../../.opencode/plugins/specweft-task-orchestration.js";
import { TaskOrchestrationStore, defaultOrchestrationStatePath } from "../../src/core/task-orchestration-store.js";

const roots: string[] = [];
function harness() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "specweft-opencode-hook-"));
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
    "specweft.queue.resume_ack": { description: "resume", input: {} },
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
      expect(switched.tools["specweft.queue.resume_ack"]).toBeDefined();
    } finally {
      await dispose();
    }
  });

  it("automatically pauses, requeues and nudges the same task after an execution ends", async () => {
    const h = harness();
    const dispose = await (plugin as any).setup(h.ctx);
    try {
      await new Promise((resolve) => setTimeout(resolve, 0));
      await h.hooks.get("prompt")!(prompt("Recoverable task", "m1"));
      await h.hooks.get("context")!(context());
      const queued = await h.store.listQueue({ projectId: "plugin-project" });
      const oldLock = await h.store.getLockStatus("plugin-project");

      h.emit({ type: "session.execution.started", data: { sessionID: "session-a" } });
      h.emit({ type: "session.execution.succeeded", data: { sessionID: "session-a" } });
      await new Promise((resolve) => setTimeout(resolve, 100));

      expect((await h.store.getQueueEntry(queued[0].taskId))?.status).toBe("queued");
      expect(await h.store.getLockStatus("plugin-project")).toBeUndefined();
      expect(h.ctx.session.prompt).toHaveBeenCalledWith({
        sessionID: "session-a", text: `/specweft-resume ${queued[0].taskId}`,
      });

      const resumedPrompt = prompt(`/specweft-resume ${queued[0].taskId}`, "resume");
      await h.hooks.get("prompt")!(resumedPrompt);
      const resumed = context();
      await h.hooks.get("context")!(resumed);
      const newLock = await h.store.getLockStatus("plugin-project");
      expect(newLock?.token).not.toBe(oldLock?.token);
      expect(resumed.tools.write).toBeUndefined();
      expect((await h.store.getCheckpoint(queued[0].taskId))?.status).toBe("paused");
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
