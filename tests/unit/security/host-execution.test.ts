import { describe, expect, it } from "vitest";
import {
  buildHostExecutionEnv,
  executeOnHost,
} from "../../../src/security/host-execution.js";

describe("host-native execution", () => {
  it("runs a command directly on the current host and captures output", async () => {
    const result = await executeOnHost({
      executable: process.execPath,
      args: ["-e", "process.stdout.write('host-native-ok')"],
      cwd: process.cwd(),
      env: buildHostExecutionEnv(),
      timeoutMs: 5_000,
    });

    expect(result.executionMode).toBe("host-native");
    expect(result.ok).toBe(true);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe("host-native-ok");
    expect(result.timedOut).toBe(false);
  });

  it("does not invoke a shell to interpret arguments", async () => {
    const result = await executeOnHost({
      executable: process.execPath,
      args: ["-e", "process.stdout.write(process.argv[1])", "literal & value"],
      cwd: process.cwd(),
      env: buildHostExecutionEnv(),
      timeoutMs: 5_000,
    });

    expect(result.ok).toBe(true);
    expect(result.stdout).toBe("literal & value");
  });

  it("reports non-zero exit codes", async () => {
    const result = await executeOnHost({
      executable: process.execPath,
      args: ["-e", "process.exit(7)"],
      cwd: process.cwd(),
      env: buildHostExecutionEnv(),
      timeoutMs: 5_000,
    });

    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(7);
  });

  it("bounds captured output", async () => {
    const result = await executeOnHost({
      executable: process.execPath,
      args: ["-e", "process.stdout.write('x'.repeat(10000))"],
      cwd: process.cwd(),
      env: buildHostExecutionEnv(),
      timeoutMs: 5_000,
      maxOutputBytes: 1024,
    });

    expect(Buffer.byteLength(result.stdout, "utf8")).toBeLessThanOrEqual(1024);
    expect(result.stdoutTruncated).toBe(true);
  });

  it("times out and requests process termination", async () => {
    const result = await executeOnHost({
      executable: process.execPath,
      args: ["-e", "setTimeout(() => {}, 5000)"],
      cwd: process.cwd(),
      env: buildHostExecutionEnv(),
      timeoutMs: 100,
    });

    expect(result.timedOut).toBe(true);
    expect(result.ok).toBe(false);
    expect(result.error).toContain("timeout");
  });

  it("builds a minimal environment and passes only allowlisted custom keys", () => {
    const env = buildHostExecutionEnv(["MADE_IN_ZINJIRA_TEST_ALLOWED"], {
      PATH: "test-path",
      SYSTEMROOT: "test-root",
      SECRET_SHOULD_NOT_PASS: "secret",
      MADE_IN_ZINJIRA_TEST_ALLOWED: "yes",
    });

    expect(env.PATH).toBe("test-path");
    expect(env.SYSTEMROOT).toBe("test-root");
    expect(env.MADE_IN_ZINJIRA_TEST_ALLOWED).toBe("yes");
    expect(env.SECRET_SHOULD_NOT_PASS).toBeUndefined();
  });
});
