/**
 * DeepSeek Harness (DSH) bridge.
 *
 * Delegates task execution to an external DeepSeek Harness CLI when one is
 * available, and otherwise falls back to a small honest native subset
 * (read a file inside the workspace, run the test suite, report status).
 * Unsupported native operations fail explicitly instead of pretending to run.
 *
 * CLI contract (mockable in tests): the CLI is invoked as
 *   <cli> run --task <openCodeTaskId> --project <projectId> <userRequest...>
 * with stdout/stderr captured and exit code propagated. A trailing JSON line
 * on stdout, if present, is parsed into result metadata.
 *
 * Governance preserved: a delegation never steals another task's project
 * lease (checked via the orchestration store when configured), write-like
 * operations can require a SpecWeft approval first, and execution is
 * host-native with timeout + cancellation. No sandbox is introduced.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { TaskOrchestrationStore } from "./core/task-orchestration-store.js";
import type { ApprovalManager } from "./security/approval-manager.js";
import type { TaskManager } from "./core/task-manager.js";
import type { GitService } from "./core/git-service.js";
import type { OpencodeIntegration } from "./mcp/opencode-integration.js";

export interface DeepSeekHarnessConfig {
  /** DSH CLI path or binary name. Falls back to DEEPSEEK_HARNESS_CLI env, then PATH. */
  readonly dshCliPath?: string;
  /** DSH API endpoint (informational; execution is CLI-based). */
  readonly apiEndpoint?: string;
  /** Default timeout for DSH operations (ms). Default 300000. */
  readonly defaultTimeoutMs?: number;
  /** Working directory for native fallback operations. Default process.cwd(). */
  readonly cwd?: string;
  /** Enable debug logging to stderr. */
  readonly debug?: boolean;
  /** Custom environment variables for the DSH subprocess. */
  readonly env?: Record<string, string>;
}

export interface DshExecutionResult {
  readonly success: boolean;
  readonly exitCode?: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly durationMs: number;
  readonly taskId?: string;
  readonly metadata?: Record<string, unknown>;
}

export interface DshTaskDelegation {
  readonly openCodeTaskId: string;
  /** Real user identity that owns DSH write approvals. */
  readonly userId?: string;
  readonly dshTaskId?: string;
  readonly userRequest: string;
  readonly projectId: string;
  readonly allowedOperations: readonly string[];
  readonly forbiddenOperations: readonly string[];
  readonly timeoutMs?: number;
  readonly requireApprovalForWrites?: boolean;
  /** Workspace-relative file for the native `read` operation. */
  readonly targetPath?: string;
  /** Pre-approved approval ID for write-like operations (when approval was granted). */
  readonly approvalId?: string;
}

export interface DshStatusMonitor {
  readonly serviceAvailable: boolean;
  readonly sessionStatus?: string;
  readonly activeTasks?: readonly string[];
  readonly queueLength?: number;
}

export enum DshErrorType {
  CLI_NOT_FOUND = "CLI_NOT_FOUND",
  EXECUTION_FAILED = "EXECUTION_FAILED",
  TIMEOUT_EXCEEDED = "TIMEOUT_EXCEEDED",
  TASK_CANCELLED = "TASK_CANCELLED",
  PERMISSION_DENIED = "PERMISSION_DENIED",
  INVALID_CONFIGURATION = "INVALID_CONFIGURATION",
  CHECKPOINT_INTEGRITY = "CHECKPOINT_INTEGRITY",
}

export interface DshError {
  readonly type: DshErrorType;
  readonly message: string;
  readonly originalError?: Error;
  readonly recoverable: boolean;
}

export interface DeepSeekHarnessBridgeOptions {
  readonly config: DeepSeekHarnessConfig;
  readonly orchestrationStore?: TaskOrchestrationStore;
  readonly approvalManager?: ApprovalManager;
  /** Accepted for wiring compatibility; execution does not depend on these. */
  readonly taskManager?: TaskManager;
  readonly gitService?: GitService;
  readonly opencodeIntegration?: OpencodeIntegration;
}

interface ProcessOutcome {
  readonly exitCode?: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
  readonly cancelled: boolean;
}

const WRITE_LIKE = new Set(["write", "implement", "edit", "patch", "file.write", "terminal.execute", "bash", "shell"]);
const NATIVE_OPERATIONS = new Set(["read", "test", "status"]);
const MAX_OUTPUT_BYTES = 1_000_000;

export class DeepSeekHarnessBridge {
  private readonly config: DeepSeekHarnessConfig;
  private readonly orchestrationStore?: TaskOrchestrationStore;
  private readonly approvalManager?: ApprovalManager;
  private readonly defaultTimeoutMs: number;
  private readonly cwd: string;
  private readonly running = new Map<string, AbortController>();
  private readonly results = new Map<string, DshExecutionResult>();
  private resolvedCli: string | undefined;
  private cliResolved = false;

  constructor(options: DeepSeekHarnessBridgeOptions) {
    this.config = options.config;
    this.orchestrationStore = options.orchestrationStore;
    this.approvalManager = options.approvalManager;
    this.defaultTimeoutMs = options.config.defaultTimeoutMs ?? 300_000;
    this.cwd = path.resolve(options.config.cwd ?? process.cwd());
  }

  private log(message: string): void {
    if (this.config.debug) console.error(`[DeepSeekHarnessBridge] ${message}`);
  }

  /** Resolve the DSH CLI path: config, then env, then PATH/common locations. */
  resolveCliPath(): string | undefined {
    if (this.cliResolved) return this.resolvedCli;
    this.cliResolved = true;
    const configured = this.config.dshCliPath || process.env.DSH_CLI_PATH || process.env.DEEPSEEK_HARNESS_CLI;
    const candidates: string[] = [];
    if (configured) candidates.push(configured);
    const names = process.platform === "win32"
      ? ["dsh.cmd", "dsh.exe", "dsh", "deepseek-harness.cmd", "deepseek-harness.exe", "deepseek-harness"]
      : ["dsh", "deepseek-harness"];
    for (const dir of (process.env.PATH ?? "").split(path.delimiter).filter(Boolean)) {
      for (const name of names) candidates.push(path.join(dir, name));
    }
    candidates.push(
      path.join(os.homedir(), ".deepseek", "harness", "cli.js"),
      path.join(os.homedir(), "deepseek-harness", "index.js"),
    );
    this.resolvedCli = candidates.find((candidate) => {
      try { return fs.statSync(candidate).isFile(); } catch { return false; }
    });
    return this.resolvedCli;
  }

  async isAvailable(): Promise<boolean> {
    return this.resolveCliPath() !== undefined;
  }

  async getStatus(projectId?: string): Promise<DshStatusMonitor> {
    const serviceAvailable = await this.isAvailable();
    let queueLength: number | undefined;
    if (projectId && this.orchestrationStore) {
      queueLength = (await this.orchestrationStore.listQueue({ projectId, status: "queued" })).length;
    }
    return {
      serviceAvailable,
      sessionStatus: serviceAvailable ? "cli-available" : "cli-unavailable",
      activeTasks: [...this.running.keys()],
      queueLength,
    };
  }

  /** Cancel a running delegation by OpenCode task ID. Returns false if not running. */
  cancelTask(taskId: string): boolean {
    const controller = this.running.get(taskId);
    if (!controller) return false;
    controller.abort();
    return true;
  }

  getResult(taskId: string): DshExecutionResult | undefined {
    return this.results.get(taskId);
  }

  private failure(
    delegation: DshTaskDelegation,
    type: DshErrorType,
    message: string,
    startedAt: number,
    extra: Partial<DshExecutionResult> = {},
  ): DshExecutionResult {
    const result: DshExecutionResult = {
      success: false,
      stdout: extra.stdout ?? "",
      stderr: extra.stderr ?? message,
      durationMs: Date.now() - startedAt,
      taskId: delegation.openCodeTaskId,
      metadata: { errorType: type, ...(extra.metadata ?? {}) },
      ...(extra.exitCode !== undefined ? { exitCode: extra.exitCode } : {}),
    };
    this.results.set(delegation.openCodeTaskId, result);
    return result;
  }

  async executeTask(delegation: DshTaskDelegation): Promise<DshExecutionResult> {
    const startedAt = Date.now();
    if (!delegation.openCodeTaskId.trim() || !delegation.projectId.trim() || !delegation.userRequest.trim() ||
      delegation.allowedOperations.length === 0) {
      return this.failure(delegation, DshErrorType.INVALID_CONFIGURATION,
        "A task ID, project ID, user request and non-empty allowedOperations are required", startedAt);
    }
    const forbidden = delegation.allowedOperations.filter((op) => delegation.forbiddenOperations.includes(op));
    if (forbidden.length > 0) {
      return this.failure(delegation, DshErrorType.PERMISSION_DENIED,
        `Forbidden operation(s) requested: ${forbidden.join(", ")}`, startedAt);
    }
    if (this.orchestrationStore) {
      const lock = await this.orchestrationStore.getLockStatus(delegation.projectId);
      if (lock && lock.taskId !== delegation.openCodeTaskId) {
        return this.failure(delegation, DshErrorType.PERMISSION_DENIED,
          `Project ${delegation.projectId} is locked by task ${lock.taskId}`, startedAt);
      }
    }
    const writeLike = delegation.allowedOperations.some((op) => WRITE_LIKE.has(op.toLowerCase()));
    if (writeLike && delegation.requireApprovalForWrites) {
      if (!this.approvalManager) {
        return this.failure(delegation, DshErrorType.PERMISSION_DENIED,
          "Write operations require approval but no approval manager is configured", startedAt);
      }
      if (!delegation.userId?.trim()) {
        return this.failure(delegation, DshErrorType.PERMISSION_DENIED,
          "A real user identity is required for DSH write approvals", startedAt);
      }
      if (!delegation.approvalId) {
        const approval = await this.approvalManager.createApproval({
          userId: delegation.userId!,
          sessionId: delegation.openCodeTaskId,
          taskId: delegation.openCodeTaskId,
          projectId: delegation.projectId,
          agentSessionId: "deepseek-harness-bridge",
          policyVersion: "1",
          operation: "file.write",
          target: delegation.targetPath ?? delegation.userRequest.slice(0, 200),
          workingDirectory: this.cwd,
          purpose: `DeepSeek Harness delegation: ${delegation.userRequest.slice(0, 200)}`,
          riskSummary: "DSH delegation requested write-like operations",
        });
        return this.failure(delegation, DshErrorType.PERMISSION_DENIED,
          "Approval required before write-like DSH operations", startedAt,
          { metadata: { approvalId: approval.id, approvalRequired: true } });
      }
      const approval = this.approvalManager.getApproval(delegation.approvalId);
      if (!approval) {
        return this.failure(delegation, DshErrorType.PERMISSION_DENIED,
          "DSH write approval is missing", startedAt,
          { metadata: { approvalId: delegation.approvalId, approvalRequired: true } });
      }
      const consumed = await this.approvalManager.consumeApproval(approval.id, approval.nonce, {
        taskId: delegation.openCodeTaskId,
        projectId: delegation.projectId,
        agentSessionId: "deepseek-harness-bridge",
        operation: "file.write",
        target: delegation.targetPath ?? delegation.userRequest.slice(0, 200),
        arguments: [],
        workingDirectory: this.cwd,
        policyVersion: approval.policyVersion,
        decidedBy: delegation.userId,
      });
      if (!consumed.ok) {
        return this.failure(delegation, DshErrorType.PERMISSION_DENIED,
          `DSH write approval could not be consumed: ${consumed.reason}`, startedAt,
          { metadata: { approvalId: delegation.approvalId, approvalRequired: true } });
      }
    }

    const controller = new AbortController();
    this.running.set(delegation.openCodeTaskId, controller);
    try {
      const cli = this.resolveCliPath();
      if (cli) {
        return await this.executeViaCli(cli, delegation, controller.signal, startedAt);
      }
      return await this.executeNative(delegation, controller.signal, startedAt);
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));
      return this.failure(delegation, DshErrorType.EXECUTION_FAILED, err.message, startedAt);
    } finally {
      this.running.delete(delegation.openCodeTaskId);
    }
  }

  private commandFor(cli: string, args: readonly string[]): { command: string; args: string[]; shell: boolean } {
    if (/\.(js|mjs|cjs)$/i.test(cli)) {
      return { command: process.execPath, args: [cli, ...args], shell: false };
    }
    if (/\.(cmd|bat)$/i.test(cli)) {
      return { command: cli, args: [...args], shell: true };
    }
    return { command: cli, args: [...args], shell: false };
  }

  private async executeViaCli(
    cli: string,
    delegation: DshTaskDelegation,
    signal: AbortSignal,
    startedAt: number,
  ): Promise<DshExecutionResult> {
    const { command, args, shell } = this.commandFor(cli, [
      "headless", "--json", "--approval-policy", "never", delegation.userRequest,
    ]);
    const outcome = await this.runProcess(command, args, delegation.timeoutMs ?? this.defaultTimeoutMs, signal, this.cwd, shell, true);
    if (outcome.cancelled) {
      return this.failure(delegation, DshErrorType.TASK_CANCELLED, "DSH execution cancelled", startedAt, { stdout: outcome.stdout, stderr: outcome.stderr });
    }
    if (outcome.timedOut) {
      return this.failure(delegation, DshErrorType.TIMEOUT_EXCEEDED, "DSH execution timed out", startedAt, { stdout: outcome.stdout, stderr: outcome.stderr });
    }
    const events = outcome.stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        try { return JSON.parse(line) as Record<string, unknown>; } catch { return undefined; }
      })
      .filter((value): value is Record<string, unknown> => value !== undefined);
    const finalEvent = [...events].reverse().find((event) => event.type === "final");
    const completed = finalEvent?.reason && typeof finalEvent.reason === "object" && !Array.isArray(finalEvent.reason)
      ? (finalEvent.reason as Record<string, unknown>).kind === "completed"
      : undefined;
    let metadata: Record<string, unknown> = { backend: "dsh-cli" };
    if (finalEvent) metadata = { ...metadata, ...finalEvent };
    const success =
      !outcome.cancelled &&
      !outcome.timedOut &&
      completed !== false &&
      (outcome.exitCode === 0 || finalEvent !== undefined);
    const result: DshExecutionResult = {
      success,
      ...(outcome.exitCode !== undefined ? { exitCode: outcome.exitCode } : {}),
      stdout: outcome.stdout,
      stderr: outcome.stderr,
      durationMs: Date.now() - startedAt,
      taskId: delegation.openCodeTaskId,
      metadata,
    };
    this.results.set(delegation.openCodeTaskId, result);
    this.log(`DSH execution finished success=${result.success} exit=${outcome.exitCode}`);
    return result;
  }

  private async executeNative(
    delegation: DshTaskDelegation,
    signal: AbortSignal,
    startedAt: number,
  ): Promise<DshExecutionResult> {
    const ops = delegation.allowedOperations.map((op) => op.toLowerCase());
    const unsupported = ops.filter((op) => !NATIVE_OPERATIONS.has(op));
    if (unsupported.length > 0) {
      return this.failure(delegation, DshErrorType.CLI_NOT_FOUND,
        `DeepSeek Harness CLI is not available and native fallback does not support operation(s): ${unsupported.join(", ")}`,
        startedAt, { metadata: { backend: "native-unavailable" } });
    }
    const timeoutMs = delegation.timeoutMs ?? this.defaultTimeoutMs;
    if (ops.includes("status")) {
      const status = await this.getStatus(delegation.projectId);
      const result: DshExecutionResult = {
        success: true, exitCode: 0, stdout: JSON.stringify(status), stderr: "",
        durationMs: Date.now() - startedAt, taskId: delegation.openCodeTaskId,
        metadata: { backend: "native", operation: "status" },
      };
      this.results.set(delegation.openCodeTaskId, result);
      return result;
    }
    if (ops.includes("read")) {
      if (!delegation.targetPath) {
        return this.failure(delegation, DshErrorType.INVALID_CONFIGURATION,
          "Native read operation requires targetPath", startedAt);
      }
      const absolute = path.resolve(this.cwd, delegation.targetPath);
      if (absolute !== this.cwd && !absolute.startsWith(this.cwd + path.sep)) {
        return this.failure(delegation, DshErrorType.PERMISSION_DENIED,
          "Native read target escapes the workspace", startedAt);
      }
      try {
        const realCwd = fs.realpathSync(this.cwd);
        const realTarget = fs.realpathSync(absolute);
        if (realTarget !== realCwd && !realTarget.startsWith(realCwd + path.sep)) {
          return this.failure(delegation, DshErrorType.PERMISSION_DENIED,
            "Native read target escapes the workspace", startedAt);
        }
      } catch {
        // A missing target is handled by readFile below.
      }
      try {
        const content = await fs.promises.readFile(absolute, "utf8");
        const result: DshExecutionResult = {
          success: true, exitCode: 0, stdout: content, stderr: "",
          durationMs: Date.now() - startedAt, taskId: delegation.openCodeTaskId,
          metadata: { backend: "native", operation: "read", path: delegation.targetPath },
        };
        this.results.set(delegation.openCodeTaskId, result);
        return result;
      } catch (error) {
        return this.failure(delegation, DshErrorType.EXECUTION_FAILED,
          error instanceof Error ? error.message : String(error), startedAt);
      }
    }
    // Remaining supported native operation: test.
    const npx = process.platform === "win32" ? "npx.cmd" : "npx";
    const outcome = await this.runProcess(npx, ["vitest", "run"], timeoutMs, signal, this.cwd);
    if (outcome.cancelled) {
      return this.failure(delegation, DshErrorType.TASK_CANCELLED, "Native test execution cancelled", startedAt, { stdout: outcome.stdout, stderr: outcome.stderr });
    }
    if (outcome.timedOut) {
      return this.failure(delegation, DshErrorType.TIMEOUT_EXCEEDED, "Native test execution timed out", startedAt, { stdout: outcome.stdout, stderr: outcome.stderr });
    }
    const result: DshExecutionResult = {
      success: outcome.exitCode === 0,
      ...(outcome.exitCode !== undefined ? { exitCode: outcome.exitCode } : {}),
      stdout: outcome.stdout, stderr: outcome.stderr,
      durationMs: Date.now() - startedAt, taskId: delegation.openCodeTaskId,
      metadata: { backend: "native", operation: "test" },
    };
    this.results.set(delegation.openCodeTaskId, result);
    return result;
  }

  private runProcess(
    command: string,
    args: readonly string[],
    timeoutMs: number,
    signal: AbortSignal,
    cwd: string = this.cwd,
    shell: boolean = false,
    stopAfterFinalEvent: boolean = false,
  ): Promise<ProcessOutcome> {
    return new Promise((resolve) => {
      const child = spawn(command, [...args], {
        cwd,
        env: { ...process.env, ...(this.config.env ?? {}) },
        shell,
      });
      let stdout = "";
      let stderr = "";
      let settled = false;
      let processExited = false;
      const finish = (outcome: ProcessOutcome): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
        resolve(outcome);
      };
      const onAbort = (): void => {
        child.kill();
        finish({ stdout, stderr, timedOut: false, cancelled: true });
      };
      const timer = setTimeout(() => {
        child.kill();
        finish({ stdout, stderr, timedOut: true, cancelled: false });
      }, Math.max(1, timeoutMs));
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });
      child.stdout?.on("data", (chunk: Buffer) => {
        if (stdout.length < MAX_OUTPUT_BYTES) stdout += chunk.toString("utf8");
        if (stopAfterFinalEvent && /"type"\s*:\s*"final"/.test(stdout) && !processExited) {
          setTimeout(() => {
            if (!processExited && !settled) {
              try { child.kill(); } catch { /* already exited */ }
            }
          }, 250);
        }
      });
      child.stderr?.on("data", (chunk: Buffer) => {
        if (stderr.length < MAX_OUTPUT_BYTES) stderr += chunk.toString("utf8");
      });
      child.on("error", (error) => {
        processExited = true;
        finish({ stdout, stderr: `${stderr}${error.message}`, timedOut: false, cancelled: false });
      });
      child.on("close", (code) => {
        processExited = true;
        finish({ exitCode: code ?? undefined, stdout, stderr, timedOut: false, cancelled: false });
      });
    });
  }
}

export function createDeepSeekHarnessBridge(
  options: DeepSeekHarnessBridgeOptions,
): DeepSeekHarnessBridge {
  return new DeepSeekHarnessBridge(options);
}

export const defaultDeepSeekHarnessConfig: DeepSeekHarnessConfig = {
  defaultTimeoutMs: 300_000,
  debug: false,
};
