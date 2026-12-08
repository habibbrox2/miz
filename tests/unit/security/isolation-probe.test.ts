/**
 * Unit tests for the SpecWeft isolation capability probe.
 *
 * Covers probe result structure, check availability, and recommendation logic.
 * Uses mocked execFileSync so no real system commands run.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { probeIsolation } from "../../../src/security/isolation-probe.js";

const mockExecFileSync = vi.hoisted(() => vi.fn());

vi.mock("node:child_process", () => ({
  ...(vi.importActual("node:child_process") as object),
  execFileSync: mockExecFileSync,
}));

beforeEach(() => {
  vi.clearAllMocks();
});

/** Command-aware mock registry. Each test populates responses keyed by command. */
const responses = new Map<string, string | null>();

mockExecFileSync.mockImplementation((cmd: string, args: ReadonlyArray<string>) => {
  const cmdName = cmd.toLowerCase();
  const allArgs = [...(args ?? [])].join(" ");
  let key = "";
  if (cmdName === "whoami" && args.length === 0) key = "whoami";
  else if (cmdName === "whoami" && allArgs.includes("/groups")) key = "whoami-groups";
  else if (cmdName === "icacls" && allArgs.includes("/?")) key = "icacls";
  else if (cmdName === "where") key = "where";
  else if (cmdName === "fsutil") key = "fsutil";
  const val = responses.get(key);
  if (val === undefined) throw new Error(`unmocked command: ${cmd} ${allArgs}`);
  return val;
});

function mockExec(key: string, output: string | null) {
  responses.set(key, output);
}

beforeEach(() => {
  vi.clearAllMocks();
  responses.clear();
});

describe("isolation probe", () => {
  it("returns a structured probe result", () => {
    mockExec("whoami", "ALIF-HOME\\user");
    mockExec("whoami-groups", ""); // no admin, no integrity
    mockExec("icacls", ""); // icacls available (empty output = truthy)
    mockExec("where", null); // not found
    mockExec("fsutil", ""); // not NTFS
    const result = probeIsolation();
    expect(result.host.os).toBe("win32");
    expect(result.checks.length).toBeGreaterThan(0);
    expect(result.summary.total).toBe(result.checks.length);
    expect(result.summary.available + result.summary.denied).toBe(result.summary.total);
    expect(["restricted-token-acl", "job-object-only", "vm-sandbox", "unsupported"].includes(result.recommendation)).toBe(true);
    expect(typeof result.reason).toBe("string");
  });

  it("recommends restricted-token-acl when admin + icacls available", () => {
    mockExec("whoami", "ALIF-HOME\\admin");
    mockExec("whoami-groups", "Mandatory Label\\High Mandatory Level\n... S-1-5-32-544 ...");
    mockExec("icacls", "icacls help");
    mockExec("where", null);
    mockExec("fsutil", "File System Name : NTFS");
    const result = probeIsolation();
    expect(result.host.isAdmin).toBe(true);
    expect(result.recommendation).toBe("restricted-token-acl");
    expect(result.reason).toContain("restricted token");
  });

  it("recommends job-object-only when not admin but Windows available", () => {
    mockExec("whoami", "ALIF-HOME\\user");
    mockExec("whoami-groups", ""); // no admin
    mockExec("icacls", "");
    mockExec("where", null);
    mockExec("fsutil", "");
    const result = probeIsolation();
    expect(result.host.isAdmin).toBe(false);
    expect(result.recommendation).toBe("job-object-only");
    expect(result.reason).toContain("lifecycle control");
  });

  it("reports integrity level when detectable", () => {
    mockExec("whoami", "ALIF-HOME\\user");
    mockExec("whoami-groups", "Mandatory Label\\Medium Mandatory Level");
    mockExec("icacls", "");
    mockExec("where", null);
    mockExec("fsutil", "");
    const result = probeIsolation();
    expect(result.host.integrityLevel).toContain("Medium Mandatory Level");
  });
});
