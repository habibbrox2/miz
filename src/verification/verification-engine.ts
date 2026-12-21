/**
 * Made in Zinjira verification engine.
 *
 * Runs automated checks (tests, type checks, linting, builds, security scans) and
 * records exact evidence. Per §6.H: never report a test as passed unless it actually
 * ran and returned a successful result. A non-zero exit code or a thrown error is a
 * failure — never a false-positive success.
 */

import { spawn } from "node:child_process";
import type {
  VerificationEngine,
  CheckInput,
  CheckResult,
  VerificationResult,
  VerificationStatus,
} from "./types.js";

export class VerificationEngineImpl implements VerificationEngine {
  /**
   * Run a single check command with argument arrays (never shell concatenation).
   * Captures exit code, bounded stdout/stderr, duration, and termination reason.
   */
  async runCheck(input: CheckInput): Promise<CheckResult> {
    const startedAt = new Date();
    const startTime = Date.now();

    let stdout = "";
    let stderr = "";
    let exitCode: number | null = null;
    let terminated = false;

    const proc = spawn(input.command, input.args, {
      cwd: input.cwd,
      env: Object.fromEntries(input.environment ?? []),
      stdio: ["pipe", "pipe", "pipe"],
    });

    const timeoutId = setTimeout(() => {
      terminated = true;
      try {
        proc.kill("SIGTERM");
      } catch {
        // ignore
      }
    }, input.timeoutMs);

    proc.stdout.on("data", (d: Buffer) => {
      stdout += d.toString("utf8");
    });
    proc.stderr.on("data", (d: Buffer) => {
      stderr += d.toString("utf8");
    });

    proc.on("close", (code: number | null) => {
      exitCode = code ?? null;
    });
    proc.on("error", (err: Error) => {
      stderr += err.message;
      exitCode = null;
      terminated = true;
    });

    // Wait for the process to close (with a polling fallback).
    await new Promise<void>((resolve) => {
      const check = () => {
        if (exitCode !== null || terminated) {
          resolve();
          return;
        }
        setTimeout(check, 100);
      };
      check();
    });

    clearTimeout(timeoutId);

    const completedAt = new Date();
    const durationMs = completedAt.getTime() - startTime;

    // A check passes ONLY if it ran (exitCode is not null) and exit code is 0.
    // A null exit code (process error) or non-zero exit code is a failure.
    const status: VerificationStatus =
      exitCode === 0 ? "passed" : exitCode === null ? "error" : "failed";

    return {
      checkId: input.checkId,
      name: input.name,
      status,
      command: `${input.command} ${input.args.join(" ")}`,
      exitCode,
      stdout: this.sanitize(stdout),
      stderr: this.sanitize(stderr),
      durationMs,
      evidence: this.summarizeEvidence(status, exitCode, stdout),
      ranAt: startedAt.toISOString(),
    };
  }

  /**
   * Run a suite of checks. Overall status is "passed" only if every check passed.
   */
  async runSuite(
    inputs: CheckInput[],
    taskId: string,
  ): Promise<VerificationResult> {
    const startedAt = new Date();
    const startTime = Date.now();
    const checks: CheckResult[] = [];

    for (const input of inputs) {
      checks.push(await this.runCheck(input));
    }

    const completedAt = new Date();
    const durationMs = completedAt.getTime() - startTime;

    const overallStatus: VerificationStatus =
      checks.length === 0
        ? "skipped"
        : checks.every((c) => c.status === "passed")
        ? "passed"
        : checks.some((c) => c.status === "error")
        ? "error"
        : "failed";

    return {
      taskId,
      overallStatus,
      checks,
      startedAt: startedAt.toISOString(),
      completedAt: completedAt.toISOString(),
      durationMs,
    };
  }

  /** Sanitize output: never return secrets or full file contents. Keep it bounded. */
  private sanitize(output: string): string {
    const maxLen = 4000;
    const trimmed = output.slice(0, maxLen);
    // Redact potential secrets (naive: long hex strings, tokens).
    return trimmed.replace(/\b[A-Za-z0-9]{40,}\b/g, "[REDACTED]");
  }

  /** Produce a concise evidence summary (metadata only, no secrets). */
  private summarizeEvidence(
    status: VerificationStatus,
    exitCode: number | null,
    stdout: string,
  ): string {
    const lines = stdout.split("\n").filter((l) => l.trim().length > 0);
    const tail = lines.slice(-5).join(" | ");
    return `status=${status}; exitCode=${exitCode ?? "null"}; stdoutLines=${lines.length}; tail=${tail.slice(0, 200)}`;
  }
}
