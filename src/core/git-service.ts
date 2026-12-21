/**
 * Made in Zinjira Git service.
 *
 * Wraps the `git` CLI via argument arrays (never shell concatenation), capturing
 * exit code, bounded stdout/stderr, and duration. All operations run inside the
 * execution boundary.
 *
 * Per docs/specifications/complete-mvp-implementation-master-instruction.md §14
 * and docs/architecture/security-model.md §7:
 *   - `git status` / `git diff` — read-only, allowed within isolated project scope
 *   - `git commit` / `git push` / `git merge` / `git.remote.change` — separate
 *     explicit approval required
 *   - Deploy / publish / destructive migration — denied until explicitly authorized
 *
 * This service performs git operations only; it does not decide approval. The
 * approval brokers gate protected operations before this service is invoked.
 */

import { spawn, type ChildProcess, execFileSync } from "node:child_process";

export type GitOperation =
  | "status"
  | "diff"
  | "log"
  | "branch"
  | "commit"
  | "push"
  | "merge"
  | "remote"
  | "checkout"
  | "worktree";

export interface GitResult {
  readonly command: string;
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly durationMs: number;
  readonly terminated: boolean;
  readonly terminationReason?: "timeout" | "cancel" | "crash" | "completed";
}

export interface GitServiceOptions {
  /** Path to the git executable. Defaults to resolving "git" on PATH. */
  executablePath?: string;
  /** Default timeout for git operations (ms). */
  defaultTimeoutMs?: number;
}

/** Read-only git operations that require no separate approval. */
export const READ_ONLY_OPERATIONS: ReadonlySet<GitOperation> = new Set([
  "status",
  "diff",
  "log",
  "branch",
]);

/** Write/destructive git operations that require separate explicit approval. */
export const APPROVAL_REQUIRED_OPERATIONS: ReadonlySet<GitOperation> = new Set([
  "commit",
  "push",
  "merge",
  "remote",
  "checkout",
  "worktree",
]);

export class GitService {
  private executablePath: string;
  private defaultTimeoutMs: number;
  private running = new Map<string, { proc: ChildProcess; resolve?: (v: void) => void }>();

  constructor(options: GitServiceOptions = {}) {
    this.executablePath = options.executablePath ?? "git";
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 60000;
  }

  /** Detect whether git is available. */
  detect(): boolean {
    try {
      execFileSync(this.executablePath, ["--version"], {
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 5000,
      });
      return true;
    } catch {
      return false;
    }
  }

  /** Report the installed git version. */
  version(): string | undefined {
    try {
      const out = execFileSync(this.executablePath, ["--version"], {
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 5000,
        encoding: "utf-8",
      });
      return (out as unknown as string).trim();
    } catch {
      return undefined;
    }
  }

  /**
   * Run a git command inside the execution boundary.
   * `operation` is used for audit/logging; `args` is the exact argument array
   * passed to git (never shell-concatenated).
   */
  async run(
    operation: GitOperation,
    args: ReadonlyArray<string>,
    cwd: string,
    options: {
      timeoutMs?: number;
      environment?: ReadonlyArray<[string, string]>;
      sessionId?: string;
    } = {},
  ): Promise<GitResult> {
    const startTime = Date.now();
    const timeoutMs = options.timeoutMs ?? this.defaultTimeoutMs;

    const proc = spawn(this.executablePath, args, {
      cwd,
      env: {
        ...process.env,
        ...Object.fromEntries(options.environment ?? []),
      },
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    proc.stdout.on("data", (d) => (stdout += d.toString()));
    proc.stderr.on("data", (d) => (stderr += d.toString()));

    let settled = false;
    let exitCode: number | null = null;
    let terminationReason: GitResult["terminationReason"] = "completed";

    const timeoutId = setTimeout(() => {
      if (!settled) {
        terminationReason = "timeout";
        proc.kill("SIGTERM");
      }
    }, timeoutMs);

    const finish = (code: number | null, reason: GitResult["terminationReason"]) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      exitCode = code;
      terminationReason = reason;
      this.running.delete(options.sessionId ?? "");
    };

    proc.on("close", (code) => finish(code, "completed"));
    proc.on("error", (err) => {
      stderr += err.message;
      finish(-1, "crash");
    });

    if (options.sessionId) {
      this.running.set(options.sessionId, { proc });
    }

    return new Promise<GitResult>((resolve) => {
      const check = () => {
        if (settled) {
          resolve({
            command: `git ${operation} ${args.join(" ")}`,
            exitCode,
            stdout: this.sanitize(stdout),
            stderr: this.sanitize(stderr),
            durationMs: Date.now() - startTime,
            terminated: terminationReason !== "completed",
            terminationReason,
          });
          return;
        }
        setTimeout(check, 100);
      };
      check();
    });
  }

  /** Cancel a running git operation. */
  cancel(sessionId: string): void {
    const entry = this.running.get(sessionId);
    if (!entry) return;
    try {
      entry.proc.kill("SIGTERM");
    } catch {
      // process may already be gone
    }
    setTimeout(() => {
      try {
        entry.proc.kill("SIGKILL");
      } catch {
        // ignore
      }
    }, 5000);
    this.running.delete(sessionId);
  }

  /** Check whether a git operation is still running. */
  isRunning(sessionId: string): boolean {
    const entry = this.running.get(sessionId);
    if (!entry) return false;
    return !entry.proc.killed;
  }

  /**
   * Get the working tree status for a project (read-only).
   */
  async status(cwd: string, options: { timeoutMs?: number } = {}): Promise<GitResult> {
    return this.run("status", ["status", "--porcelain=v1"], cwd, options);
  }

  /**
   * Get the diff for a project (read-only).
   */
  async diff(
    cwd: string,
    options: { timeoutMs?: number; extraArgs?: ReadonlyArray<string> } = {},
  ): Promise<GitResult> {
    return this.run(
      "diff",
      ["diff", ...(options.extraArgs ?? [])],
      cwd,
      options,
    );
  }

  /**
   * Check whether an operation requires approval.
   */
  requiresApproval(operation: GitOperation): boolean {
    return APPROVAL_REQUIRED_OPERATIONS.has(operation);
  }

  /** Sanitize output: never return secrets. Keep bounded. */
  private sanitize(output: string): string {
    const maxLen = 4000;
    return output.slice(0, maxLen).replace(/\b[A-Za-z0-9]{40,}\b/g, "[REDACTED]");
  }
}
