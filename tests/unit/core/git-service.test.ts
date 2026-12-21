/**
 * Unit tests for the Made in Zinjira Git service.
 *
 * Covers detect, version, run (status/diff/log), cancellation, read-only vs
 * approval-required operation classification.
 * Uses a fake git executable so no real git repo is required.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { GitService, READ_ONLY_OPERATIONS, APPROVAL_REQUIRED_OPERATIONS } from "../../../src/core/git-service.js";

const mockSpawn = vi.hoisted(() => vi.fn());
const mockExecFileSync = vi.hoisted(() => vi.fn());

vi.mock("node:child_process", () => ({
  ...(vi.importActual("node:child_process") as object),
  spawn: mockSpawn,
  execFileSync: mockExecFileSync,
}));

function makeService(executablePath = "fake-git") {
  return new GitService({ executablePath, defaultTimeoutMs: 10000 });
}

function makeFakeProc(exitCode = 0, stdout = "", stderr = "") {
  const handlers = new Map<string, Array<(arg?: Error | number) => void>>();
  let pendingClose: number | null = null;
  const proc = {
    stdout: { on: vi.fn() },
    stderr: { on: vi.fn() },
    stdin: { write: vi.fn(), end: vi.fn() },
    kill: vi.fn(),
    killed: false,
    on: vi.fn((event: string, handler: (arg?: Error | number) => void) => {
      if (!handlers.has(event)) handlers.set(event, []);
      handlers.get(event)!.push(handler);
      if (event === "close" && pendingClose !== null) {
        setTimeout(() => handler(pendingClose as number), 0);
      }
    }),
    __triggerClose: (code = exitCode) => {
      const hs = handlers.get("close") ?? [];
      if (hs.length === 0) {
        pendingClose = code;
        return;
      }
      hs.forEach((h) => h(code));
    },
    __triggerError: () => {
      const hs = handlers.get("error") ?? [];
      hs.forEach((h) => h(new Error("ENOENT")));
    },
  };
  // Feed buffered stdout/stderr once handlers are registered.
  setTimeout(() => {
    proc.stdout.on.mock.calls.forEach((c: any[]) => {
      c[1](Buffer.from(stdout));
    });
    proc.stderr.on.mock.calls.forEach((c: any[]) => {
      c[1](Buffer.from(stderr));
    });
  }, 5);
  return proc as any;
}

describe("git service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSpawn.mockClear();
    mockExecFileSync.mockClear();
  });

  it("detect returns true when --version succeeds", async () => {
    mockExecFileSync.mockReturnValue("git version 2.56.0.windows.3");
    const service = makeService();
    expect(service.detect()).toBe(true);
  });

  it("detect returns false when --version fails", async () => {
    mockExecFileSync.mockImplementation(() => {
      throw new Error("not found");
    });
    const service = makeService();
    expect(service.detect()).toBe(false);
  });

  it("version returns parsed output", async () => {
    mockExecFileSync.mockReturnValue("git version 2.56.0.windows.3\n");
    const service = makeService();
    expect(service.version()).toBe("git version 2.56.0.windows.3");
  });

  it("run spawns with argument array (no shell string)", async () => {
    const proc = makeFakeProc(0, " M src/foo.ts\n");
    mockSpawn.mockReturnValue(proc);

    const service = makeService();
    const promise = service.run("status", ["status", "--porcelain=v1"], "F:/Development/Tools/SpecWeft");
    proc.__triggerClose(0);
    const result = await promise;

    expect(mockSpawn).toHaveBeenCalledTimes(1);
    const [cmd, args] = mockSpawn.mock.calls[0];
    expect(cmd).toBe("fake-git");
    expect(args).toEqual(["status", "--porcelain=v1"]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain(" M src/foo.ts");
  });

  it("status is read-only", () => {
    expect(READ_ONLY_OPERATIONS.has("status")).toBe(true);
  });

  it("diff is read-only", () => {
    expect(READ_ONLY_OPERATIONS.has("diff")).toBe(true);
  });

  it("commit requires approval", () => {
    expect(APPROVAL_REQUIRED_OPERATIONS.has("commit")).toBe(true);
  });

  it("push requires approval", () => {
    expect(APPROVAL_REQUIRED_OPERATIONS.has("push")).toBe(true);
  });

  it("merge requires approval", () => {
    expect(APPROVAL_REQUIRED_OPERATIONS.has("merge")).toBe(true);
  });

  it("status convenience method runs git status", async () => {
    const proc = makeFakeProc(0, " M src/foo.ts\n");
    mockSpawn.mockReturnValue(proc);

    const service = makeService();
    const promise = service.status("F:/Development/Tools/SpecWeft");
    proc.__triggerClose(0);
    const result = await promise;

    expect(mockSpawn).toHaveBeenCalledTimes(1);
    const [cmd, args] = mockSpawn.mock.calls[0];
    expect(cmd).toBe("fake-git");
    expect(args[0]).toBe("status");
    expect(result.exitCode).toBe(0);
  });

  it("diff convenience method runs git diff", async () => {
    const proc = makeFakeProc(0, "diff --git a/src/foo.ts\n");
    mockSpawn.mockReturnValue(proc);

    const service = makeService();
    const promise = service.diff("F:/Development/Tools/SpecWeft");
    proc.__triggerClose(0);
    const result = await promise;

    expect(mockSpawn).toHaveBeenCalledTimes(1);
    const [cmd, args] = mockSpawn.mock.calls[0];
    expect(cmd).toBe("fake-git");
    expect(args[0]).toBe("diff");
    expect(result.exitCode).toBe(0);
  });

  it("cancel kills the process", async () => {
    const proc = makeFakeProc(0);
    mockSpawn.mockReturnValue(proc);

    const service = makeService();
    const promise = service.run("status", ["status"], "F:/Development/Tools/SpecWeft", { sessionId: "sess_1" });

    service.cancel("sess_cancel");
    expect(proc.kill).not.toHaveBeenCalled(); // wrong session id

    service.cancel("sess_1");
    expect(proc.kill).toHaveBeenCalledWith("SIGTERM");

    proc.__triggerClose(0);
    await promise;
  });

  it("isRunning reflects tracked sessions", async () => {
    const proc = makeFakeProc(0);
    mockSpawn.mockReturnValue(proc);

    const service = makeService();
    const promise = service.run("status", ["status"], "F:/Development/Tools/SpecWeft", { sessionId: "sess_run" });
    proc.__triggerClose(0);
    await promise;

    expect(service.isRunning("sess_run")).toBe(false);
    expect(service.isRunning("nonexistent")).toBe(false);
  });
});
