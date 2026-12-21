/**
 * Made in Zinjira OpenCode agent adapter.
 *
 * Adapts the OpenCode CLI (opencode-cli) to the AgentAdapter contract.
 * Uses argument arrays (never shell concatenation), captures exit code /
 * bounded stdout/stderr / duration, and enforces timeout + cancellation.
 *
 * OpenCode CLI invocation is non-interactive: the task brief is passed as
 * an argument or via stdin, and results are captured from stdout/stderr.
 * Exact CLI flags are resolved at runtime via validateInterface().
 */

import {
  spawn,
  type ChildProcess,
  execFileSync,
} from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  AgentAdapter,
  AgentKind,
  type AgentCapabilities,
  type AgentStartInput,
  type AgentResult,
} from "../base.js";

export type { AgentResult };

function resolveDefaultOpenCodeExecutable(): string {
  if (process.platform === "win32" && process.env.APPDATA) {
    const cliRoot = path.join(process.env.APPDATA, "ai.opencode.desktop", "cli");
    try {
      const versions = fs.readdirSync(cliRoot, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && /^\d+\.\d+\.\d+-x64$/.test(entry.name))
        .map((entry) => entry.name)
        .sort((a, b) =>
          b.replace(/-x64$/, "").localeCompare(a.replace(/-x64$/, ""), undefined, { numeric: true }),
        );
      for (const version of versions) {
        const candidate = path.join(cliRoot, version, "opencode-cli.exe");
        if (fs.existsSync(candidate)) return candidate;
      }
    } catch {
      // Fall back to PATH resolution when the Desktop-managed CLI is absent.
    }
  }
  return "opencode";
}

function extractOpenCodeSessionId(output: string): string | undefined {
  for (const line of output.split(/\r?\n/)) {
    try {
      const event = JSON.parse(line) as {
        sessionID?: unknown;
        sessionId?: unknown;
        type?: unknown;
      };
      if (typeof event.sessionID === "string") return event.sessionID;
      if (typeof event.sessionId === "string") return event.sessionId;
      if (event.type === "session.created" && typeof event.sessionID === "string") {
        return event.sessionID;
      }
    } catch {
      // Ignore non-JSON progress lines; JSON mode may still emit diagnostics.
    }
  }
  return undefined;
}

export interface OpenCodeAdapterOptions {
  /** Path to the opencode executable. Defaults to resolving "opencode" on PATH. */
  executablePath?: string;
}

export class OpenCodeAdapter implements AgentAdapter {
  readonly kind: AgentKind = "opencode";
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

  constructor(options: OpenCodeAdapterOptions = {}) {
    this.executablePath =
      options.executablePath ??
      process.env.MADE_IN_ZINJIRA_OPENCODE_PATH ??
      process.env.SPECWEFT_OPENCODE_PATH ?? // Legacy alias
      resolveDefaultOpenCodeExecutable();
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

    // OpenCode's documented non-interactive interface is "run".
    // A native ID resumes that exact session; omission creates a new session.
    const nativeSessionId = input.resumeFromSessionId ?? input.session.nativeSessionId;
    const args: string[] = [
      "run",
      ...(nativeSessionId ? ["--session", nativeSessionId] : []),
      "--format", "json",
      input.taskBrief,
    ];

    const proc = spawn(this.executablePath, args, {
      cwd: input.workingDirectory,
      env: {
        ...process.env,
        ...Object.fromEntries(input.environment ?? []),
        MADE_IN_ZINJIRA_TASK_ID: input.session.taskId,
        MADE_IN_ZINJIRA_AGENT_SESSION_ID: input.session.id,
        // Legacy aliases kept for existing hooks and integrations.
        SPECWEFT_TASK_ID: input.session.taskId,
        SPECWEFT_AGENT_SESSION_ID: input.session.id,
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

    // The task brief is passed as a positional argument to "opencode run".
    proc.stdin?.end();

    return new Promise<AgentResult>((resolve) => {
      const check = () => {
        if (settled) {
          const nativeId = extractOpenCodeSessionId(stdout) ?? nativeSessionId;
          resolve({
            sessionId: input.session.id,
            nativeSessionId: nativeId,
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
    // Wait briefly for graceful termination, then force kill.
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
        reason: `Could not resolve OpenCode version at ${this.executablePath}`,
      };
    }
    try {
      const help = execFileSync(this.executablePath, ["run", "--help"], {
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 5000,
        encoding: "utf-8",
      }) as unknown as string;
      if (!help.includes("--session") || !help.includes("--format")) {
        return { compatible: false, reason: "OpenCode run is missing required --session/--format flags" };
      }
      return { compatible: true, reason: `OpenCode ${version}; run/session resume flags verified` };
    } catch {
      return { compatible: false, reason: "Could not verify OpenCode run/session resume flags" };
    }
  }
}
