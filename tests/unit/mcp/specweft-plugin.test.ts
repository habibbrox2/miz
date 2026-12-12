import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import plugin from "../../../.opencode/plugins/specweft-task-orchestration.js";
import { TaskOrchestrationStore, defaultOrchestrationStatePath } from "../../../src/core/task-orchestration-store.js";

const roots: string[] = [];
function harness() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "specweft-plugin-"));
  roots.push(root);
  vi.stubEnv("LOCALAPPDATA", root);
  const hooks = new Map<string, (event: any) => Promise<void> | void>();
  let permission: ((event: any) => Promise<void> | void) | undefined;
  const ctx = {
    location: { directory: root, project: { id: "plugin-test" } },
    session: {
      hook: vi.fn(async (name: string, fn: (event: any) => Promise<void> | void) => {
        hooks.set(name, fn); return { dispose: vi.fn() };
      }),
      prompt: vi.fn(async () => ({ id: "prompt" })),
    },
    permission: { hook: vi.fn(async (_name: string, fn: (event: any) => Promise<void> | void) => {
      permission = fn; return { dispose: vi.fn() };
    }) },
    event: { subscribe: async function* () {} },
  };
  return {
    ctx, hooks, permission: () => permission!,
    store: new TaskOrchestrationStore({ statePath: defaultOrchestrationStatePath(), defaultLeaseMs: 30_000 }),
  };
}
function context(model = { providerID: "openai", modelID: "gpt-test" }) {
  return {
    sessionID: "session-a", model, system: [], messages: [], options: {}, agent: "build",
    tools: {
      write: { description: "write", input: {} },
      bash: { description: "terminal", input: {} },
      "specweft.queue.resume_ack": { description: "ack", input: {} },
    },
  };
}
afterEach(() => {
  vi.unstubAllEnvs();
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});
describe("SpecWeft persistent orchestration plugin", () => {
  it("queues the initial prompt, claims FIFO lease, and creates checkpoint", async () => {
    const h = harness(); const cleanup = await (plugin as any).setup(h.ctx);
    try {
      const event = { sessionID: "session-a", messageID: "m1", prompt: { text: "Implement A" }, metadata: {}, delivery: "steer" };
      await h.hooks.get("prompt")!(event);
      expect(event.delivery).toBe("queue");
      const [entry] = await h.store.listQueue({ projectId: "plugin-test" });
      expect(entry.sequence).toBe(1);
      await h.hooks.get("context")!(context());
      expect(await h.store.getLockStatus("plugin-test")).toMatchObject({ taskId: entry.taskId, ownerSessionId: "session-a" });
      expect(await h.store.getCheckpoint(entry.taskId)).toMatchObject({ status: "active", agent: { model: "gpt-test" } });
    } finally { cleanup(); }
  });
  it("blocks write tools after a model switch until exact checkpoint hash is acknowledged", async () => {
    const h = harness(); const cleanup = await (plugin as any).setup(h.ctx);
    try {
      const event = { sessionID: "session-a", messageID: "m1", prompt: { text: "Implement A" }, metadata: {}, delivery: "steer" };
      await h.hooks.get("prompt")!(event);
      await h.hooks.get("context")!(context());
      const [entry] = await h.store.listQueue({ projectId: "plugin-test" });
      const changed = context({ providerID: "anthropic", modelID: "claude-test" });
      await h.hooks.get("context")!(changed);
      const checkpoint = await h.store.getCheckpoint(entry.taskId);
      const lock = await h.store.getLockStatus("plugin-test");
      expect(checkpoint?.status).toBe("switch-pending");
      expect(changed.tools.write).toBeUndefined();
      await h.store.acknowledgeResume({
        projectId: "plugin-test", taskId: entry.taskId, ownerSessionId: "session-a",
        lockToken: lock!.token, expectedCheckpointHash: checkpoint!.integritySha256,
      });
      const resumed = context({ providerID: "anthropic", modelID: "claude-test" });
      await h.hooks.get("context")!(resumed);
      expect(resumed.tools.write).toBeDefined();
    } finally { cleanup(); }
  });
  it("denies mutation permission without a valid lease", async () => {
    const h = harness(); const cleanup = await (plugin as any).setup(h.ctx);
    try {
      const action: any = { sessionID: "other-session", action: "write", resources: ["src/a.ts"], effect: "allow" };
      await h.permission()(action);
      expect(action.effect).toBe("deny");
      expect(action.message).toContain("execution lease");
    } finally { cleanup(); }
  });
});
