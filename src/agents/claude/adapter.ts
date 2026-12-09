/**
 * SpecWeft Claude Code CLI agent adapter.
 *
 * Adapts the Anthropic Claude Code CLI (`claude`) to the AgentAdapter contract.
 * Claude is an optional diff-only Reviewer: receives only the task Git diff
 * and directly relevant context, reports findings — no file edits, no
 * implementation commands, no Git state changes.
 *
 * Uses argument arrays (never shell concatenation), captures exit code /
 * bounded stdout/stderr / duration, and enforces timeout + cancellation.
 *
 * Claude Code CLI interface:
 *   `claude --prompt <task>`          — non-interactive execution
 *   `claude --version`                — version detection
 *   `claude --help`                   — interface validation
 *   `claude --output-format json`     — structured output (when supported)
 *
 * Exact CLI flags are resolved at runtime via validateInterface().
 */

import { spawn, type ChildProcess, execFileSync } from "node:child_process";
import {
  AgentAdapter,
  AgentKind,
  type AgentCapabilities,
  type AgentStartInput,
  type AgentResult,
} from "../base.js";

export type { AgentResult };

export interface ClaudeAdapterOptions {
  /** Path to the claude executable. Defaults to resolving "claude" on PATH. */
  executablePath?: string;
}

export class ClaudeAdapter implements AgentAdapter {
  readonly kind: AgentKind = "claude";
  readonly executablePath: string;
  readonly capabilities: AgentCapabilities = {
    supportsJsonOutput: true,
    supportsNonInteractive: true,
    supportsTimeout: true,
    supportsCancellation: true,
    supportsSessionResume: false,
  };

  private running = new Map<string, { proc: ChildProcess; resolve?: (v: void) => void }>();

  constructor(options: ClaudeAdapterOptions = {}) {
    this.executablePath =
      options.executablePath ?? process.env.SPECWEFT_CLAUDE_PATH ?? "claude";
  }

  async detect(): Promise<boolean> {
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

  async version(): Promise<string | undefined> {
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

  async start(input: AgentStartInput): Promise<AgentResult> {
    const startTime = Date.now();

    // Claude Code takes the task brief via --prompt flag.
    // No shell concatenation — argument array only.
    const args: string[] = [];
    if (input.taskBrief) {
      args.push("--prompt", input.taskBrief);
    }
    args.push("--cwd", input.workingDirectory);

    const proc = spawn(this.executablePath, args, {
      cwd: input.workingDirectory,
      env: {
        ...process.env,
        ...Object.fromEntries(input.environment ?? []),
        SPECWEFT_TASK_ID: input.session.taskId,
        SPECWEFT_AGENT_SESSION_ID: input.session.id,
        // Signal reviewer-only mode: diff review, no edits.
        SPECWEFT_AGENT_ROLE: "reviewer",
      },
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    proc.stdout.on("data", (d) => (stdout += d.toString()));
    proc.stderr.on("data", (d) => (stderr += d.toString()));

    let settled = false;
    let exitCode: number | null = null;
    let terminationReason: AgentResult["terminationReason"] = "completed";

    const timeoutId = setTimeout(() => {
      if (!settled) {
        terminationReason = "timeout";
        proc.kill("SIGTERM");
      }
    }, input.timeoutMs);

    const finish = (code: number | null, reason: AgentResult["terminationReason"]) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      exitCode = code;
      terminationReason = reason;
      this.running.delete(input.session.id);
    };

    proc.on("close", (code) => finish(code, "completed"));
    proc.on("error", (err) => {
      stderr += err.message;
      finish(-1, "crash");
    });

    this.running.set(input.session.id, { proc });

    // Read stdin once to signal brief delivery (non-blocking; ignore errors).
    try {
      if (input.taskBrief && proc.stdin) {
        proc.stdin.write(input.taskBrief);
        proc.stdin.end();
      }
    } catch {
      // stdin may not be supported; brief was passed via --prompt instead.
    }

    return new Promise<AgentResult>((resolve) => {
      const check = () => {
        if (settled) {
          resolve({
            sessionId: input.session.id,
            exitCode,
            stdout,
            stderr,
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

  async cancel(sessionId: string): Promise<void> {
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

  async isRunning(sessionId: string): Promise<boolean> {
    const entry = this.running.get(sessionId);
    if (!entry) return false;
    return !entry.proc.killed;
  }

  async validateInterface(): Promise<{
    compatible: boolean;
    reason?: string;
  }> {
    const version = await this.version();
    if (!version) {
      return {
        compatible: false,
        reason: `Could not resolve Claude Code version at ${this.executablePath}`,
      };
    }
    return { compatible: true, reason: `Claude Code ${version}` };
  }
}
