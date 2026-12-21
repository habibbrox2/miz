/**
 * Unit tests for the Made in Zinjira Codex CLI adapter.
 *
 * Covers detect, version, start/cancel/isRunning, and interface validation.
 * Uses a fake executable path so no real Codex CLI is required.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { CodexAdapter } from "../../../../src/agents/codex/adapter.js";
import type { AgentSession } from "../../../../src/core/task-types.js";

const mockSpawn = vi.hoisted(() => vi.fn());
const mockExecFileSync = vi.hoisted(() => vi.fn());

vi.mock("node:child_process", () => ({
  ...(vi.importActual("node:child_process") as object),
  spawn: mockSpawn,
  execFileSync: mockExecFileSync,
}));

function makeAdapter(executablePath = "fake-codex") {
  return new CodexAdapter({ executablePath });
}

function makeSession(id = "sess_1", taskId = "task_1"): AgentSession {
  return {
    id: id as any,
    taskId: taskId as any,
    agent: "codex",
    executablePath: "codex",
    cwd: "F:/Development/Tools/SpecWeft",
  } as AgentSession;
}

function makeFakeProc() {
  const handlers = new Map<string, Array<(code?: number) => void>>();
  let pendingClose: number | null = null;
  const proc = {
    stdout: { on: vi.fn() },
    stderr: { on: vi.fn() },
    stdin: { write: vi.fn(), end: vi.fn() },
    kill: vi.fn(),
    killed: false,
    on: vi.fn((event: string, handler: (code?: number) => void) => {
      if (!handlers.has(event)) handlers.set(event, []);
      handlers.get(event)!.push(handler);
      if (event === "close" && pendingClose !== null) {
        setTimeout(() => handler(pendingClose as number), 0);
      }
    }),
    __triggerClose: (code = 0) => {
      const hs = handlers.get("close") ?? [];
      if (hs.length === 0) {
        pendingClose = code;
        return;
      }
      hs.forEach((h) => h(code));
    },
  };
  return proc as any;
}

describe("Codex adapter", () => {
  it("does not advertise native resume until live continuation is verified", () => {
    expect(makeAdapter().capabilities.supportsSessionResume).toBe(false);
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockSpawn.mockClear();
    mockExecFileSync.mockClear();
  });

  it("detect returns true when --version succeeds", async () => {
    mockExecFileSync.mockReturnValue("codex-cli 0.174.0");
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
    mockExecFileSync.mockReturnValue("codex-cli 0.174.0\n");
    const adapter = makeAdapter();
    expect(await adapter.version()).toBe("codex-cli 0.174.0");
  });

  it("validateInterface verifies exec and resume flags", async () => {
    mockExecFileSync.mockImplementation((_command: string, args: string[]) => {
      if (args[0] === "--version") return "codex-cli 0.174.0";
      if (args[0] === "exec" && args[1] === "resume") {
        return "Usage: codex exec resume [OPTIONS] [SESSION_ID] [PROMPT] --json";
      }
      return "Usage: codex exec --json --cd <DIR>";
    });
    const adapter = makeAdapter();
    const result = await adapter.validateInterface();
    expect(result.compatible).toBe(true);
    expect(result.reason).toContain("0.174.0");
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
    const promise = adapter.start({
      session: makeSession("sess_start", "task_start"),
      taskBrief: "Write a specification for feature X",
      workingDirectory: "F:/Development/Tools/SpecWeft",
      environment: [],
      timeoutMs: 30000,
    });
    proc.__triggerClose(0);
    const result = await promise;

    expect(mockSpawn).toHaveBeenCalledTimes(1);
    const [cmd, args] = mockSpawn.mock.calls[0];
    expect(cmd).toBe("fake-codex");
    expect(args).toEqual([
      "exec", "--json", "--cd", "F:/Development/Tools/SpecWeft",
      "Write a specification for feature X",
    ]);
    expect(result.exitCode).toBe(0);
    expect(result.terminated).toBe(false);
  });

  it("resumes the exact native Codex thread ID", async () => {
    const proc = makeFakeProc();
    mockSpawn.mockReturnValue(proc);
    const adapter = makeAdapter();
    const promise = adapter.start({
      session: { ...makeSession("sess_resume"), nativeSessionId: "thread-native-123" },
      taskBrief: "Continue from checkpoint",
      workingDirectory: "F:/Development/Tools/SpecWeft",
      timeoutMs: 30000,
    });
    proc.__triggerClose(0);
    await promise;
    const [, args] = mockSpawn.mock.calls[0];
    expect(args).toEqual([
      "exec", "resume", "thread-native-123", "Continue from checkpoint", "--json",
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

    await adapter.cancel("sess_cancel");
    expect(proc.kill).toHaveBeenCalledWith("SIGTERM");

    proc.__triggerClose(0);
    await startPromise;
  });

  it("isRunning reflects tracked sessions", async () => {
    const proc = makeFakeProc();
    mockSpawn.mockReturnValue(proc);

    const adapter = makeAdapter();
    const promise = adapter.start({
      session: makeSession("sess_run", "task_run"),
      taskBrief: "brief",
      workingDirectory: "F:/Development/Tools/SpecWeft",
      environment: [],
      timeoutMs: 30000,
    });
    proc.__triggerClose(0);
    await promise;

    expect(await adapter.isRunning("sess_run")).toBe(false);
    expect(await adapter.isRunning("nonexistent")).toBe(false);
  });
});
