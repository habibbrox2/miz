/**
 * Unit tests for the Made in Zinjira verification engine.
 *
 * Covers pass/fail/error status, non-zero exit code = failure (no false positives),
 * and suite aggregation.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { VerificationEngineImpl } from "../../../src/verification/verification-engine.js";

const mockSpawn = vi.hoisted(() => vi.fn());

vi.mock("node:child_process", () => ({
  ...(vi.importActual("node:child_process") as object),
  spawn: mockSpawn,
}));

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
      // Deliver a close that arrived before the handler was registered.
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

describe("verification engine", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSpawn.mockClear();
  });

  it("passes when exit code is 0", async () => {
    const proc = makeFakeProc(0, "tests passed\n");
    mockSpawn.mockReturnValue(proc);

    const engine = new VerificationEngineImpl();
    const promise = engine.runCheck({
      checkId: "chk_1",
      name: "unit tests",
      command: "vitest",
      args: ["run"],
      cwd: "F:/Development/Tools/SpecWeft",
      timeoutMs: 30000,
    });
    proc.__triggerClose(0);
    const result = await promise;

    expect(result.status).toBe("passed");
    expect(result.exitCode).toBe(0);
    expect(mockSpawn).toHaveBeenCalledWith("vitest", ["run"], expect.anything());
  });

  it("fails when exit code is non-zero (no false positive)", async () => {
    const proc = makeFakeProc(1, "", "test failure");
    mockSpawn.mockReturnValue(proc);

    const engine = new VerificationEngineImpl();
    const promise = engine.runCheck({
      checkId: "chk_2",
      name: "failing test",
      command: "vitest",
      args: ["run"],
      cwd: "F:/Development/Tools/SpecWeft",
      timeoutMs: 30000,
    });
    proc.__triggerClose(1);
    const result = await promise;

    expect(result.status).toBe("failed");
    expect(result.exitCode).toBe(1);
  });

  it("errors when process emits an error event (exitCode null)", async () => {
    const proc = makeFakeProc(0);
    mockSpawn.mockReturnValue(proc);

    const engine = new VerificationEngineImpl();
    const promise = engine.runCheck({
      checkId: "chk_err",
      name: "missing command",
      command: "nonexistent",
      args: [],
      cwd: "F:/Development/Tools/SpecWeft",
      timeoutMs: 30000,
    });
    proc.__triggerError();
    const result = await promise;

    expect(result.status).toBe("error");
    expect(result.exitCode).toBeNull();
  });

  it("suite passes only when all checks pass", async () => {
    const proc1 = makeFakeProc(0, "ok\n");
    mockSpawn.mockReturnValueOnce(proc1);
    const proc2 = makeFakeProc(0, "ok2\n");
    mockSpawn.mockReturnValueOnce(proc2);

    const engine = new VerificationEngineImpl();
    const promise = engine.runSuite(
      [
        {
          checkId: "c1",
          name: "check 1",
          command: "vitest",
          args: ["run"],
          cwd: "F:/Development/Tools/SpecWeft",
          timeoutMs: 30000,
        },
        {
          checkId: "c2",
          name: "check 2",
          command: "vitest",
          args: ["run"],
          cwd: "F:/Development/Tools/SpecWeft",
          timeoutMs: 30000,
        },
      ],
      "task_1",
    );
    proc1.__triggerClose(0);
    proc2.__triggerClose(0);
    const suite = await promise;

    expect(suite.overallStatus).toBe("passed");
    expect(suite.checks.length).toBe(2);
  });

  it("suite fails when any check fails", async () => {
    const proc1 = makeFakeProc(0, "ok\n");
    mockSpawn.mockReturnValueOnce(proc1);
    const proc2 = makeFakeProc(1, "", "fail\n");
    mockSpawn.mockReturnValueOnce(proc2);

    const engine = new VerificationEngineImpl();
    const promise = engine.runSuite(
      [
        {
          checkId: "c1",
          name: "check 1",
          command: "vitest",
          args: ["run"],
          cwd: "F:/Development/Tools/SpecWeft",
          timeoutMs: 30000,
        },
        {
          checkId: "c2",
          name: "check 2",
          command: "vitest",
          args: ["run"],
          cwd: "F:/Development/Tools/SpecWeft",
          timeoutMs: 30000,
        },
      ],
      "task_1",
    );
    proc1.__triggerClose(0);
    proc2.__triggerClose(1);
    const suite = await promise;

    expect(suite.overallStatus).toBe("failed");
  });
});
