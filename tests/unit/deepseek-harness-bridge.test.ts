import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  DeepSeekHarnessBridge,
  DshErrorType,
  type DshTaskDelegation,
} from "../../src/deepseek-harness-bridge.js";
import { TaskOrchestrationStore } from "../../src/core/task-orchestration-store.js";
import { OpencodeIntegration } from "../../src/mcp/opencode-integration.js";
import type { ApprovalManager } from "../../src/security/approval-manager.js";

const roots: string[] = [];

function tempRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "specweft-dsh-"));
  roots.push(root);
  return root;
}

function mockCli(root: string): string {
  const script = path.join(root, "mock-dsh.mjs");
  fs.writeFileSync(script, `
const args = process.argv.slice(2);
const request = args.join(" ");
console.log("mock ran: " + request);
if (request.includes("hang")) {
  await new Promise((resolve) => setTimeout(resolve, 10000));
}
console.log(JSON.stringify({ type: "final", reason: { kind: request.includes("failme") ? "error" : "completed" }, mock: true }));
process.exit(request.includes("failme") ? 3 : 0);
`);
  return script;
}

function delegation(overrides: Partial<DshTaskDelegation> = {}): DshTaskDelegation {
  return {
    openCodeTaskId: "task-1",
    projectId: "proj-1",
    userId: "user_1",
    userRequest: "do the thing",
    allowedOperations: ["implement"],
    forbiddenOperations: [],
    ...overrides,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe("DeepSeekHarnessBridge", () => {
  it("executes through the CLI and parses trailing JSON metadata", async () => {
    const root = tempRoot();
    const bridge = new DeepSeekHarnessBridge({ config: { dshCliPath: mockCli(root) } });
    expect(await bridge.isAvailable()).toBe(true);
    const result = await bridge.executeTask(delegation());
    expect(result.success).toBe(true);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("mock ran:");
    expect(result.metadata).toMatchObject({ mock: true, backend: "dsh-cli" });
    expect(bridge.getResult("task-1")).toBe(result);
  });

  it("propagates CLI failure exit codes", async () => {
    const root = tempRoot();
    const bridge = new DeepSeekHarnessBridge({ config: { dshCliPath: mockCli(root) } });
    const result = await bridge.executeTask(delegation({ userRequest: "failme please" }));
    expect(result.success).toBe(false);
    expect(result.exitCode).toBe(3);
  });

  it("times out a hanging CLI execution", async () => {
    const root = tempRoot();
    const bridge = new DeepSeekHarnessBridge({ config: { dshCliPath: mockCli(root) } });
    const result = await bridge.executeTask(delegation({ userRequest: "hang", timeoutMs: 200 }));
    expect(result.success).toBe(false);
    expect(result.metadata?.errorType).toBe(DshErrorType.TIMEOUT_EXCEEDED);
  });

  it("cancels a running delegation", async () => {
    const root = tempRoot();
    const bridge = new DeepSeekHarnessBridge({ config: { dshCliPath: mockCli(root) } });
    const pending = bridge.executeTask(delegation({ userRequest: "hang", timeoutMs: 30_000 }));
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(bridge.cancelTask("task-1")).toBe(true);
    const result = await pending;
    expect(result.success).toBe(false);
    expect(result.metadata?.errorType).toBe(DshErrorType.TASK_CANCELLED);
    expect(bridge.cancelTask("task-1")).toBe(false);
  });

  it("rejects forbidden operations before execution", async () => {
    const root = tempRoot();
    const bridge = new DeepSeekHarnessBridge({ config: { dshCliPath: mockCli(root) } });
    const result = await bridge.executeTask(delegation({ forbiddenOperations: ["implement"] }));
    expect(result.success).toBe(false);
    expect(result.metadata?.errorType).toBe(DshErrorType.PERMISSION_DENIED);
    expect(result.stdout).toBe("");
  });

  it("refuses to run while another task holds the project lock", async () => {
    const root = tempRoot();
    const store = new TaskOrchestrationStore({ statePath: path.join(root, "orchestration.json") });
    await store.enqueue({ taskId: "other-task", projectId: "proj-1", title: "t", description: "d", requestedBySessionId: "session-x" });
    await store.claimNext({ projectId: "proj-1", ownerSessionId: "session-x", ownerPid: process.pid });
    const bridge = new DeepSeekHarnessBridge({
      config: { dshCliPath: mockCli(root) },
      orchestrationStore: store,
    });
    const result = await bridge.executeTask(delegation());
    expect(result.success).toBe(false);
    expect(result.metadata?.errorType).toBe(DshErrorType.PERMISSION_DENIED);
  });

  it("requires approval for write-like operations and honors an approved approval", async () => {
    const root = tempRoot();
    const created: unknown[] = [];
    const approvalManager = {
      createApproval: vi.fn(async (input: unknown) => {
        created.push(input);
        return { id: "appr_test_1" };
      }),
      getApproval: vi.fn(() => ({ id: "appr_test_1", decision: "approved", nonce: "nonce-1", decidedBy: "user_1", agentSessionId: "deepseek-harness-bridge", expiresAt: new Date(Date.now() + 60_000).toISOString() })),
      consumeApproval: vi.fn(async () => ({ ok: true, record: { id: "appr_test_1", decision: "consumed" } })),
    } as unknown as ApprovalManager;
    const bridge = new DeepSeekHarnessBridge({
      config: { dshCliPath: mockCli(root) },
      approvalManager,
    });
    const blocked = await bridge.executeTask(delegation({
      allowedOperations: ["write"],
      requireApprovalForWrites: true,
    }));
    expect(blocked.success).toBe(false);
    expect(blocked.metadata).toMatchObject({ approvalId: "appr_test_1", approvalRequired: true });
    expect(created).toHaveLength(1);

    const approved = await bridge.executeTask(delegation({
      openCodeTaskId: "task-2",
      allowedOperations: ["write"],
      requireApprovalForWrites: true,
      approvalId: "appr_test_1",
    }));
    expect(approved.success).toBe(true);
  });

  it("native fallback reads a workspace file and rejects escapes", async () => {
    const root = tempRoot();
    fs.writeFileSync(path.join(root, "hello.txt"), "hello dsh");
    vi.stubEnv("DEEPSEEK_HARNESS_CLI", path.join(root, "missing-cli"));
    vi.stubEnv("PATH", "");
    const bridge = new DeepSeekHarnessBridge({ config: { cwd: root } });
    expect(await bridge.isAvailable()).toBe(false);
    const read = await bridge.executeTask(delegation({
      allowedOperations: ["read"], targetPath: "hello.txt",
    }));
    expect(read.success).toBe(true);
    expect(read.stdout).toBe("hello dsh");
    const escapeResult = await bridge.executeTask(delegation({
      openCodeTaskId: "task-2", allowedOperations: ["read"], targetPath: "../outside.txt",
    }));
    expect(escapeResult.success).toBe(false);
    expect(escapeResult.metadata?.errorType).toBe(DshErrorType.PERMISSION_DENIED);
  });

  it("native fallback fails explicitly for unsupported operations", async () => {
    const root = tempRoot();
    vi.stubEnv("DEEPSEEK_HARNESS_CLI", path.join(root, "missing-cli"));
    vi.stubEnv("PATH", "");
    const bridge = new DeepSeekHarnessBridge({ config: { cwd: root } });
    const result = await bridge.executeTask(delegation({ allowedOperations: ["write"] }));
    expect(result.success).toBe(false);
    expect(result.metadata?.errorType).toBe(DshErrorType.CLI_NOT_FOUND);
  });

  it("rejects invalid delegations", async () => {
    const bridge = new DeepSeekHarnessBridge({ config: {} });
    const result = await bridge.executeTask(delegation({ allowedOperations: [] }));
    expect(result.metadata?.errorType).toBe(DshErrorType.INVALID_CONFIGURATION);
  });

  it("registers dsh tools on the MCP surface", () => {
    const integration = new OpencodeIntegration({
      taskManager: {} as never,
      gitService: {} as never,
      approvalManager: {} as never,
    });
    const names = integration.getTools().map((tool) => tool.name);
    expect(names).toContain("specweft.dsh.status");
    expect(names).toContain("specweft.dsh.execute");
    expect(names).toContain("specweft.dsh.cancel");
    expect(names).toContain("specweft.dsh.get_result");
  });
});
