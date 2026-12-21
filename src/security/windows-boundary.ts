/**
 * MIZ Windows execution boundary.
 *
 * Uses the native Win32 runner (`MizSandboxRunner.exe`, compiled via built-in
 * .NET Framework csc.exe) to launch processes inside a Windows Job Object with:
 * - JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE (terminates entire process tree on cancel/exit)
 * - Active process count limit and job memory limit
 * - Strict environment scrubbing (allowlisted env vars only)
 * - Optional Low Mandatory Integrity Level (S-1-16-4096) + DISABLE_MAX_PRIVILEGE
 *   for pure-console commands (Note: USER32.dll-linked runtimes like node/git/pwsh
 *   require a dedicated non-admin account or AppContainer for full FS isolation).
 */

import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export interface BoundaryExecInput {
  readonly executable: string;
  readonly args: ReadonlyArray<string>;
  readonly cwd: string;
  /** Explicit allowlisted environment map (no ambient process.env secrets). */
  readonly env?: Readonly<Record<string, string>>;
  readonly timeoutMs?: number;
  readonly maxMemoryMB?: number;
  readonly maxProcesses?: number;
  /** Attempt Low-IL + DISABLE_MAX_PRIVILEGE token (true for pure-console, false for node/git/agent runtimes). */
  readonly restrictedLowIntegrity?: boolean;
  readonly maxOutputBytes?: number;
}

export interface BoundaryExecResult {
  readonly ok: boolean;
  readonly exitCode: number | null;
  readonly timedOut: boolean;
  readonly stdout: string;
  readonly stderr: string;
  readonly boundaryMode: "restricted-low-il+job-object" | "job-object" | "unavailable";
  readonly pid?: number;
  readonly durationMs: number;
  readonly error?: string;
}

const DEFAULT_CS_PATH = path.resolve(
  process.cwd(),
  "src/security/win-job-runner/MizSandboxRunner.cs",
);
const DEFAULT_EXE_PATH = path.resolve(
  process.cwd(),
  "dist/bin/MizSandboxRunner.exe",
);
// Legacy Made in Zinjira and SpecWeft names kept for existing builds and rollback.
const LEGACY_CS_PATHS = [
  path.resolve(process.cwd(), "src/security/win-job-runner/MadeInZinjiraSandboxRunner.cs"),
  path.resolve(process.cwd(), "src/security/win-job-runner/SpecWeftSandboxRunner.cs"),
];
const LEGACY_EXE_PATHS = [
  path.resolve(process.cwd(), "dist/bin/MadeInZinjiraSandboxRunner.exe"),
  path.resolve(process.cwd(), "dist/bin/SpecWeftSandboxRunner.exe"),
];
const CSC_PATH = "C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe";

/**
 * Ensure the Win32 sandbox runner executable exists (compiling from C# source if needed).
 * Returns the executable path, or null if compilation is unavailable.
 */
export function ensureSandboxRunner(
  csPath = DEFAULT_CS_PATH,
  exePath = DEFAULT_EXE_PATH,
): string | null {
  if (process.platform !== "win32") return null;
  let sourcePath = csPath;
  let outputPath = exePath;
  if (csPath === DEFAULT_CS_PATH && exePath === DEFAULT_EXE_PATH && !fs.existsSync(csPath)) {
    const legacyIndex = LEGACY_CS_PATHS.findIndex((candidate) => fs.existsSync(candidate));
    if (legacyIndex >= 0) {
      sourcePath = LEGACY_CS_PATHS[legacyIndex];
      outputPath = LEGACY_EXE_PATHS[legacyIndex];
    }
  }
  if (fs.existsSync(outputPath)) {
    const csMtime = fs.existsSync(sourcePath) ? fs.statSync(sourcePath).mtimeMs : 0;
    const exeMtime = fs.statSync(outputPath).mtimeMs;
    if (exeMtime >= csMtime) return outputPath;
  }
  if (!fs.existsSync(sourcePath) || !fs.existsSync(CSC_PATH)) {
    // Backward compatibility: reuse an existing legacy compiled runner.
    if (outputPath === DEFAULT_EXE_PATH) {
      const legacyExe = LEGACY_EXE_PATHS.find((candidate) => fs.existsSync(candidate));
      if (legacyExe) return legacyExe;
    }
    return null;
  }
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  execFileSync(
    CSC_PATH,
    ["/nologo", "/optimize+", "/r:System.Web.Extensions.dll", `/out:${outputPath}`, sourcePath],
    { windowsHide: true, timeout: 15000 },
  );
  return fs.existsSync(outputPath) ? outputPath : null;
}

/**
 * Build a minimal scrubbed environment containing only explicitly allowed variables
 * plus essential OS execution keys (SYSTEMROOT, COMSPEC, TEMP if allowed).
 */
export function buildScrubbedEnv(
  allowedKeys: ReadonlyArray<string> = [],
  sourceEnv: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  const scrubbed: Record<string, string> = {};
  const baseline = new Set(["PATH", "SYSTEMROOT", "COMSPEC", "WINDIR"]);
  for (const key of baseline) {
    if (sourceEnv[key] !== undefined) scrubbed[key] = sourceEnv[key] as string;
  }
  for (const key of allowedKeys) {
    if (sourceEnv[key] !== undefined) {
      scrubbed[key] = sourceEnv[key] as string;
    }
  }
  return scrubbed;
}

/**
 * Execute a command inside the Windows Job Object boundary (and optional Low-IL restricted token).
 * Fails closed if the Win32 boundary runner is unavailable on Windows.
 */
export async function executeInWindowsBoundary(
  input: BoundaryExecInput,
  runnerExeOverride?: string,
): Promise<BoundaryExecResult> {
  const start = Date.now();
  const runnerExe = runnerExeOverride ?? ensureSandboxRunner();

  if (!runnerExe) {
    return {
      ok: false,
      exitCode: null,
      timedOut: false,
      stdout: "",
      stderr: "",
      boundaryMode: "unavailable",
      durationMs: Date.now() - start,
      error: "Windows boundary runner unavailable (fail closed)",
    };
  }

  const payload = JSON.stringify({
    executable: input.executable,
    args: [...input.args],
    cwd: input.cwd,
    env: input.env ?? buildScrubbedEnv([]),
    timeoutMs: input.timeoutMs ?? 30000,
    maxMemoryMB: input.maxMemoryMB ?? 512,
    maxProcesses: input.maxProcesses ?? 8,
    restrictedLowIntegrity: input.restrictedLowIntegrity ?? false,
    maxOutputBytes: input.maxOutputBytes ?? 65536,
  });

  return new Promise<BoundaryExecResult>((resolve) => {
    const proc = spawn(runnerExe, [], {
      cwd: input.cwd,
      env: {
        SYSTEMROOT: process.env.SYSTEMROOT ?? "C:\\Windows",
        PATH: process.env.PATH ?? "",
        COMSPEC: process.env.COMSPEC ?? "C:\\Windows\\System32\\cmd.exe",
      },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });

    let stdout = "";
    let stderr = "";
    proc.stdout.on("data", (d: Buffer) => {
      stdout += d.toString("utf8");
    });
    proc.stderr.on("data", (d: Buffer) => {
      stderr += d.toString("utf8");
    });

    const killTimer = setTimeout(() => {
      try {
        proc.kill("SIGKILL");
      } catch {
        // ignore
      }
    }, (input.timeoutMs ?? 30000) + 5000);

    proc.on("error", (err) => {
      clearTimeout(killTimer);
      resolve({
        ok: false,
        exitCode: null,
        timedOut: false,
        stdout: "",
        stderr: err.message,
        boundaryMode: "unavailable",
        durationMs: Date.now() - start,
        error: err.message,
      });
    });

    proc.on("close", () => {
      clearTimeout(killTimer);
      const durationMs = Date.now() - start;
      const line = stdout.trim().split(/\r?\n/).pop() ?? "";
      try {
        const parsed = JSON.parse(line) as {
          ok: boolean;
          exitCode: number | null;
          timedOut: boolean;
          stdout?: string;
          stderr?: string;
          boundaryMode?: string;
          pid?: number;
          error?: string;
        };
        resolve({
          ok: parsed.ok,
          exitCode: parsed.exitCode ?? null,
          timedOut: Boolean(parsed.timedOut),
          stdout: parsed.stdout ?? "",
          stderr: parsed.stderr ?? stderr,
          boundaryMode:
            parsed.boundaryMode === "restricted-low-il+job-object"
              ? "restricted-low-il+job-object"
              : "job-object",
          pid: parsed.pid,
          durationMs,
          error: parsed.error ?? undefined,
        });
      } catch {
        resolve({
          ok: false,
          exitCode: null,
          timedOut: false,
          stdout,
          stderr,
          boundaryMode: "unavailable",
          durationMs,
          error: `Malformed boundary runner response: ${line || stderr}`,
        });
      }
    });

    proc.stdin.write(payload + "\n");
    proc.stdin.end();
  });
}
