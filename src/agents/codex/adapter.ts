/**
 * Made in Zinjira Codex CLI agent adapter.
 *
 * Adapts the OpenAI Codex CLI (`codex`) to the AgentAdapter contract.
 * Codex is an optional one-shot Planner: specification only, no file edits,
 * no implementation commands, no Git state changes.
 *
 * Uses argument arrays (never shell concatenation), captures exit code /
 * bounded stdout/stderr / duration, and enforces timeout + cancellation.
 *
 * Codex CLI interface (verified on ALIF-HOME, codex-cli 0.174.0):
 *   `codex <prompt>`        — non-interactive execution with prompt as arg
 *   `codex --version`       — version detection
 *   `codex --help`          — interface validation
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

function extractCodexThreadId(output: string): string | undefined {
  for (const line of output.split(/\r?\n/)) {
    try {
      const event = JSON.parse(line) as {
        type?: unknown;
        thread_id?: unknown;
        threadId?: unknown;
      };
      if (event.type === "thread.started" && typeof event.thread_id === "string") {
        return event.thread_id;
      }
      if (typeof event.threadId === "string") return event.threadId;
    } catch {
      // Ignore non-JSON diagnostics.
    }
  }
  return undefined;
}

export interface CodexAdapterOptions {
  /** Path to the codex executable. Defaults to resolving "codex" on PATH. */
  executablePath?: string;
}

export class CodexAdapter implements AgentAdapter {
  readonly kind: AgentKind = "codex";
  readonly executablePath: string;
  readonly capabilities: AgentCapabilities = {
    supportsJsonOutput: true,
    supportsNonInteractive: true,
    supportsTimeout: true,
    supportsCancellation: true,
    // Native resume arguments are implemented, but real CLI E2E has not yet
    // been validated. Keep capability false until that test is completed.
    supportsSessionResume: false,
  };

  private running = new Map<string, { proc: ChildProcess; resolve?: (v: void) => void }>();

  constructor(options: CodexAdapterOptions = {}) {
    this.executablePath =
      options.executablePath ??
      process.env.MADE_IN_ZINJIRA_CODEX_PATH ??
      process.env.SPECWEFT_CODEX_PATH ?? // Legacy alias
      "codex";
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

    // Codex's supported non-interactive interface is "codex exec".
    // Resume uses the explicit thread ID; all arguments remain shell-free.
    const resumeId = input.resumeFromSessionId ?? input.session.nativeSessionId;
    const args: string[] = resumeId
      ? ["exec", "resume", resumeId, input.taskBrief, "--json"]
      : ["exec", "--json", "--cd", input.workingDirectory, input.taskBrief];

    const proc = spawn(this.executablePath, args, {
      cwd: input.workingDirectory,
      env: {
        ...process.env,
        ...Object.fromEntries(input.environment ?? []),
        MADE_IN_ZINJIRA_TASK_ID: input.session.taskId,
        MADE_IN_ZINJIRA_AGENT_SESSION_ID: input.session.id,
        // Signal planner-only mode: specification output, no edits.
        MADE_IN_ZINJIRA_AGENT_ROLE: "planner",
        // Legacy aliases kept for existing hooks and integrations.
        SPECWEFT_TASK_ID: input.session.taskId,
        SPECWEFT_AGENT_SESSION_ID: input.session.id,
        SPECWEFT_AGENT_ROLE: "planner",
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

    // The task brief is supplied as a positional argument to "codex exec".
    proc.stdin?.end();

    return new Promise<AgentResult>((resolve) => {
      const check = () => {
        if (settled) {
          resolve({
            sessionId: input.session.id,
            nativeSessionId: extractCodexThreadId(stdout) ??
              input.resumeFromSessionId ?? input.session.nativeSessionId,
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
        reason: `Could not resolve Codex version at ${this.executablePath}`,
      };
    }
    try {
      const execHelp = execFileSync(this.executablePath, ["exec", "--help"], {
        stdio: ["ignore", "pipe", "pipe"], timeout: 5000, encoding: "utf-8",
      }) as unknown as string;
      const resumeHelp = execFileSync(this.executablePath, ["exec", "resume", "--help"], {
        stdio: ["ignore", "pipe", "pipe"], timeout: 5000, encoding: "utf-8",
      }) as unknown as string;
      if (!execHelp.includes("--json") || !execHelp.includes("--cd") ||
          !resumeHelp.includes("--json") || !resumeHelp.includes("SESSION_ID")) {
        return { compatible: false, reason: "Codex exec/resume is missing required JSON, cwd, or session flags" };
      }
      return { compatible: true, reason: `Codex CLI ${version}; exec/resume flags verified` };
    } catch {
      return { compatible: false, reason: "Could not verify Codex exec/resume flags" };
    }
  }
}
