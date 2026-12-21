/**
 * Unit tests for the Made in Zinjira OpenCode adapter.
 *
 * Covers detect, version, start/cancel/isRunning, and interface validation.
 * Uses a fake executable path so no real OpenCode CLI is required.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { OpenCodeAdapter } from "../../../../src/agents/opencode/adapter.js";
import type { AgentSession } from "../../../../src/core/task-types.js";

const mockSpawn = vi.hoisted(() => vi.fn());
const mockExecFileSync = vi.hoisted(() => vi.fn());

vi.mock("node:child_process", () => ({
  ...(vi.importActual("node:child_process") as object),
  spawn: mockSpawn,
  execFileSync: mockExecFileSync,
}));

function makeAdapter(executablePath = "fake-opencode") {
  return new OpenCodeAdapter({ executablePath });
}

function makeSession(id = "sess_1", taskId = "task_1"): AgentSession {
  return {
    id: id as any,
    taskId: taskId as any,
    agent: "opencode",
    executablePath: "opencode",
    cwd: "F:/Development/Tools/SpecWeft",
  } as AgentSession;
}

function makeFakeProc() {
  const handlers = new Map<string, Array<(code?: number) => void>>();
  const proc = {
    stdout: { on: vi.fn() },
    stderr: { on: vi.fn() },
    stdin: { write: vi.fn(), end: vi.fn() },
    kill: vi.fn(),
    killed: false,
    on: vi.fn((event: string, handler: (code?: number) => void) => {
      if (!handlers.has(event)) handlers.set(event, []);
      handlers.get(event)!.push(handler);
    }),
    __triggerClose: (code = 0) => {
      const hs = handlers.get("close") ?? [];
      hs.forEach((h) => h(code));
    },
  };
  return proc as any;
}

describe("OpenCode adapter", () => {
  it("does not advertise native resume until live continuation is verified", () => {
    expect(makeAdapter().capabilities.supportsSessionResume).toBe(false);
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockSpawn.mockClear();
    mockExecFileSync.mockClear();
  });

  it("detect returns true when --version succeeds", async () => {
    mockExecFileSync.mockReturnValue("opencode-cli 2.4.3");
    const adapter = makeAdapter();
    expect(await adapter.detect()).toBe(true);
  });

  it("detect returns false when --version fails", async () => {
    mockExecFileSync.mockImplementation(() => {
      throw new Error("not found");
    });
    const adapter = makeAdapter();
    expect(await adapter.detect()).toBe(false);
  });

  it("version returns parsed output", async () => {
    mockExecFileSync.mockReturnValue("opencode-cli 2.4.3\n");
    const adapter = makeAdapter();
    expect(await adapter.version()).toBe("opencode-cli 2.4.3");
  });

  it("validateInterface verifies the documented run/session resume flags", async () => {
    mockExecFileSync.mockImplementation((_command: string, args: string[]) =>
      args[0] === "--version" ? "opencode-cli 2.4.3" : "opencode run --session ID --format json",
    );
    const adapter = makeAdapter();
    const result = await adapter.validateInterface();
    expect(result.compatible).toBe(true);
    expect(result.reason).toContain("2.4.3");
  });

  it("validateInterface returns incompatible when version fails", async () => {
    mockExecFileSync.mockImplementation(() => {
      throw new Error("not found");
    });
    const adapter = makeAdapter();
    const result = await adapter.validateInterface();
    expect(result.compatible).toBe(false);
  });

  it("start spawns with argument array (no shell string)", async () => {
    const proc = makeFakeProc();
    mockSpawn.mockReturnValue(proc);

    const adapter = makeAdapter();
    const startPromise = adapter.start({
      session: makeSession("sess_start", "task_start"),
      taskBrief: "Implement feature X",
      workingDirectory: "F:/Development/Tools/SpecWeft",
      environment: [],
      timeoutMs: 30000,
    });
    proc.__triggerClose(0);
    const result = await startPromise;

    expect(mockSpawn).toHaveBeenCalledTimes(1);
    const [cmd, args] = mockSpawn.mock.calls[0];
    expect(cmd).toBe("fake-opencode");
    expect(args).toEqual(["run", "--format", "json", "Implement feature X"]);
    expect(result.exitCode).toBe(0);
    expect(result.terminated).toBe(false);
  });

  it("resumes the exact native OpenCode session ID", async () => {
    const proc = makeFakeProc();
    mockSpawn.mockReturnValue(proc);
    const adapter = makeAdapter();
    const promise = adapter.start({
      session: { ...makeSession("sess_resume"), nativeSessionId: "ses_native_123" },
      taskBrief: "Continue from checkpoint",
      workingDirectory: "F:/Development/Tools/SpecWeft",
      timeoutMs: 30000,
    });
    proc.__triggerClose(0);
    await promise;
    const [, args] = mockSpawn.mock.calls[0];
    expect(args).toEqual([
      "run", "--session", "ses_native_123", "--format", "json", "Continue from checkpoint",
    ]);
  });

  it("cancel kills the process", async () => {
    const proc = makeFakeProc();
    mockSpawn.mockReturnValue(proc);

    const adapter = makeAdapter();
    const startPromise = adapter.start({
      session: makeSession("sess_cancel", "task_cancel"),
      taskBrief: "brief",
      workingDirectory: "F:/Development/Tools/SpecWeft",
      environment: [],
      timeoutMs: 30000,
    });

    // Cancel while process is still running (before close)
    await adapter.cancel("sess_cancel");
    expect(proc.kill).toHaveBeenCalledWith("SIGTERM");

    // Now let the start promise resolve
    proc.__triggerClose(0);
    await startPromise;
  });

  it("isRunning reflects tracked sessions", async () => {
    const proc = makeFakeProc();
    mockSpawn.mockReturnValue(proc);

    const adapter = makeAdapter();
    const startPromise = adapter.start({
      session: makeSession("sess_run", "task_run"),
      taskBrief: "brief",
      workingDirectory: "F:/Development/Tools/SpecWeft",
      environment: [],
      timeoutMs: 30000,
    });
    proc.__triggerClose(0);
    await startPromise;

    // Process closed quickly -> removed from running map
    expect(await adapter.isRunning("sess_run")).toBe(false);
    expect(await adapter.isRunning("nonexistent")).toBe(false);
  });
});
