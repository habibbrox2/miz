import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import plugin from "../../../.opencode/plugins/miz-task-orchestration.js";
import { TaskOrchestrationStore, defaultOrchestrationStatePath } from "../../../src/core/task-orchestration-store.js";

const roots: string[] = [];
function harness() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "made-in-zinjira-plugin-"));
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
      "made-in-zinjira.queue.resume_ack": { description: "ack", input: {} },
      "specweft.queue.resume_ack": { description: "legacy ack", input: {} },
    },
  };
}
afterEach(() => {
  vi.unstubAllEnvs();
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});
describe("Made in Zinjira persistent orchestration plugin", () => {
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
      expect(changed.tools["made-in-zinjira.queue.resume_ack"]).toBeDefined();
      expect(changed.tools["specweft.queue.resume_ack"]).toBeDefined();
      await h.store.acknowledgeResume({
        projectId: "plugin-test", taskId: entry.taskId, ownerSessionId: "session-a",
        lockToken: lock!.token, expectedCheckpointHash: checkpoint!.integritySha256,
      });
      const resumed = context({ providerID: "anthropic", modelID: "claude-test" });
      await h.hooks.get("context")!(resumed);
      expect(resumed.tools.write).toBeDefined();
    } finally { cleanup(); }
  });
  it("accepts legacy /specweft-resume and /specweft-stop command aliases", async () => {
    const h = harness(); const cleanup = await (plugin as any).setup(h.ctx);
    try {
      const event = { sessionID: "session-a", messageID: "m1", prompt: { text: "Implement A" }, metadata: {}, delivery: "steer" };
      await h.hooks.get("prompt")!(event);
      const [entry] = await h.store.listQueue({ projectId: "plugin-test" });
      const resumed = { sessionID: "session-a", messageID: "m2", prompt: { text: `/specweft-resume ${entry.taskId}` }, metadata: {}, delivery: "steer" };
      await h.hooks.get("prompt")!(resumed);
      expect(resumed.prompt.text).toContain("MADE IN ZINJIRA");
      const stopped = { sessionID: "session-a", messageID: "m3", prompt: { text: "/specweft-stop" }, metadata: {}, delivery: "steer" };
      await h.hooks.get("prompt")!(stopped);
      expect((await h.store.listQueue({ projectId: "plugin-test" }))[0].status).toBe("cancelled");
    } finally { cleanup(); }
  });
  it("allows normalized MIZ queue tools to bootstrap the execution lease", async () => {
    const h = harness(); const cleanup = await (plugin as any).setup(h.ctx);
    try {
      for (const actionName of [
        "miz_miz_queue_claim_next",
        "miz_made_in_zinjira_queue_resume_ack",
        "miz_queue_lock_status",
      ]) {
        const action: any = { sessionID: "session-a", agent: "orchestrator", action: actionName, resources: ["*"], effect: "allow" };
        await h.permission()(action);
        expect(action.effect).toBe("allow");
      }
    } finally { cleanup(); }
  });

  it("denies MIZ queue tools for build and other non-orchestrator agents", async () => {
    const h = harness(); const cleanup = await (plugin as any).setup(h.ctx);
    try {
      for (const agent of ["build", "plan", "general", undefined]) {
        for (const actionName of [
          "miz.queue.claim_next",
          "miz_queue_claim_next",
          "miz_miz_queue_claim_next",
          "made-in-zinjira.queue.resume_ack",
        ]) {
          const action: any = { sessionID: "session-a", agent, action: actionName, resources: ["*"], effect: "allow" };
          await h.permission()(action);
          expect(action.effect).toBe("deny");
          expect(action.message).toContain("orchestrator");
        }
      }
    } finally { cleanup(); }
  });

  it("denies mutation permission without a valid lease", async () => {
    const h = harness(); const cleanup = await (plugin as any).setup(h.ctx);
    try {
      const action: any = { sessionID: "other-session", action: "write", resources: ["src/a.ts"], effect: "allow" };
      await h.permission()(action);
      expect(action.effect).toBe("deny");
      expect(action.message).toContain("execution lease");
      const spoofed: any = { sessionID: "other-session", action: "write", resources: ["src/miz_miz_queue_claim_next.ts"], effect: "allow" };
      await h.permission()(spoofed);
      expect(spoofed.effect).toBe("deny");
    } finally { cleanup(); }
  });
});
