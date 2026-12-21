/**
 * Made in Zinjira host-native command execution.
 *
 * Commands run directly on the current host under the current user's account.
 * This deliberately does NOT create a Windows Sandbox, VM, restricted token,
 * Job Object, AppContainer, or separate execution identity.
 *
 * IMPORTANT: This is process supervision, not a security boundary. The child
 * inherits the current user's OS permissions. Native agent tools may also run
 * commands outside this approval broker.
 */

import { spawn, type ChildProcess } from "node:child_process";

export interface HostExecInput {
  readonly executable: string;
  readonly args: ReadonlyArray<string>;
  readonly cwd: string;
  readonly env?: Readonly<Record<string, string>>;
  readonly timeoutMs?: number;
  readonly maxOutputBytes?: number;
}

export interface HostExecResult {
  readonly ok: boolean;
  readonly exitCode: number | null;
  readonly timedOut: boolean;
  readonly stdout: string;
  readonly stderr: string;
  readonly stdoutTruncated: boolean;
  readonly stderrTruncated: boolean;
  readonly executionMode: "host-native";
  readonly pid?: number;
  readonly durationMs: number;
  readonly error?: string;
}

/** Build a minimal environment with Windows runtime essentials and explicit allowlisted keys. */
export function buildHostExecutionEnv(
  allowedKeys: ReadonlyArray<string> = [],
  sourceEnv: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  const env: Record<string, string> = {};
  const baseline = ["PATH", "SYSTEMROOT", "WINDIR", "COMSPEC", "TEMP", "TMP"];
  for (const key of baseline) {
    const value = sourceEnv[key];
    if (value !== undefined) env[key] = value;
  }
  for (const key of allowedKeys) {
    const value = sourceEnv[key];
    if (value !== undefined) env[key] = value;
  }
  return env;
}

function terminateProcessTree(proc: ChildProcess): void {
  if (!proc.pid) {
    try { proc.kill(); } catch { /* already exited */ }
    return;
  }

  if (process.platform === "win32") {
    // taskkill /T terminates descendants as well as the direct child.
    const killer = spawn(
      "taskkill.exe",
      ["/PID", String(proc.pid), "/T", "/F"],
      { windowsHide: true, stdio: "ignore", shell: false },
    );
    killer.on("error", () => {
      try { proc.kill(); } catch { /* best-effort fallback */ }
    });
    killer.unref();
    return;
  }

  try { proc.kill("SIGTERM"); } catch { /* already exited */ }
  const forceTimer = setTimeout(() => {
    try { proc.kill("SIGKILL"); } catch { /* already exited */ }
  }, 1500);
  forceTimer.unref();
}

function appendBounded(
  current: string,
  chunk: Buffer,
  maxBytes: number,
): { value: string; truncated: boolean } {
  const remaining = Math.max(0, maxBytes - Buffer.byteLength(current, "utf8"));
  if (remaining <= 0) return { value: current, truncated: true };
  const bytes = chunk;
  if (bytes.byteLength <= remaining) {
    return { value: current + bytes.toString("utf8"), truncated: false };
  }

  // Avoid emitting a replacement character that could exceed the byte cap
  // when the final accepted byte range cuts through a multi-byte UTF-8 code point.
  let accepted = bytes.subarray(0, remaining);
  let text = accepted.toString("utf8");
  while (Buffer.byteLength(text, "utf8") > remaining && accepted.length > 0) {
    accepted = accepted.subarray(0, accepted.length - 1);
    text = accepted.toString("utf8");
  }
  return { value: current + text, truncated: true };
}

/**
 * Execute an approved command directly on the host.
 * No shell interpolation is used; executable and arguments remain separate.
 */
export async function executeOnHost(input: HostExecInput): Promise<HostExecResult> {
  const startedAt = Date.now();
  const timeoutMs = Math.max(1, input.timeoutMs ?? 30_000);
  const maxOutputBytes = Math.max(1024, input.maxOutputBytes ?? 65_536);

  return new Promise<HostExecResult>((resolve) => {
    let stdout = "";
    let stderr = "";
    let stdoutTruncated = false;
    let stderrTruncated = false;
    let timedOut = false;
    let settled = false;
    let timeout: NodeJS.Timeout | undefined;

    const finish = (result: Omit<HostExecResult, "executionMode" | "durationMs">) => {
      if (settled) return;
      settled = true;
      if (timeout) clearTimeout(timeout);
      resolve({
        ...result,
        executionMode: "host-native",
        durationMs: Date.now() - startedAt,
      });
    };

    let child: ChildProcess;
    try {
      child = spawn(input.executable, [...input.args], {
        cwd: input.cwd,
        env: input.env ? { ...input.env } : buildHostExecutionEnv(),
        shell: false,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (error) {
      finish({
        ok: false,
        exitCode: null,
        timedOut: false,
        stdout,
        stderr,
        stdoutTruncated,
        stderrTruncated,
        error: error instanceof Error ? error.message : String(error),
      });
      return;
    }

    child.stdout?.on("data", (chunk: Buffer) => {
      const next = appendBounded(stdout, chunk, maxOutputBytes);
      stdout = next.value;
      stdoutTruncated ||= next.truncated;
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      const next = appendBounded(stderr, chunk, maxOutputBytes);
      stderr = next.value;
      stderrTruncated ||= next.truncated;
    });

    timeout = setTimeout(() => {
      timedOut = true;
      terminateProcessTree(child);
    }, timeoutMs);

    child.once("error", (error) => {
      finish({
        ok: false,
        exitCode: null,
        timedOut,
        stdout,
        stderr,
        stdoutTruncated,
        stderrTruncated,
        pid: child.pid,
        error: error.message,
      });
    });

    child.once("close", (code) => {
      finish({
        ok: code === 0 && !timedOut,
        exitCode: code,
        timedOut,
        stdout,
        stderr,
        stdoutTruncated,
        stderrTruncated,
        pid: child.pid,
        error: timedOut ? `Command exceeded timeout of ${timeoutMs}ms` : undefined,
      });
    });
  });
}
