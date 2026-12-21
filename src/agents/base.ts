/**
 * Made in Zinjira agent adapter base contract.
 *
 * Per docs/specifications/complete-mvp-implementation-master-instruction.md §6.D:
 * separate adapters for OpenCode, Codex CLI, Claude Code CLI. Do not assume all
 * CLIs support the same arguments, execution modes, JSON formats, or session
 * semantics. Use documented CLI interfaces and supported non-interactive modes.
 */

import type { AgentSession } from "../core/task-types.js";

export type AgentKind = "opencode" | "codex" | "claude";

export interface AgentCapabilities {
  readonly supportsJsonOutput: boolean;
  readonly supportsNonInteractive: boolean;
  readonly supportsTimeout: boolean;
  readonly supportsCancellation: boolean;
  readonly supportsSessionResume: boolean;
}

export interface AgentStartInput {
  readonly session: AgentSession;
  /** Structured task brief (not full repository contents). */
  readonly taskBrief: string;
  readonly workingDirectory: string;
  readonly environment?: ReadonlyArray<[string, string]>;
  readonly timeoutMs: number;
  /** Native CLI session/thread ID to resume; omitted for a new session. */
  readonly resumeFromSessionId?: string;
}

export interface AgentResult {
  /** Made in Zinjira session ID used for process tracking. */
  readonly sessionId: string;
  /** Native CLI session/thread ID, when the adapter can identify it. */
  readonly nativeSessionId?: string;
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly durationMs: number;
  readonly terminated: boolean;
  readonly terminationReason?: "timeout" | "cancel" | "crash" | "completed";
}

export interface AgentAdapter {
  readonly kind: AgentKind;
  readonly executablePath: string;
  readonly capabilities: AgentCapabilities;

  /** Detect whether the agent executable is present and executable. */
  detect(): Promise<boolean>;

  /** Report the installed agent version, or undefined if undetectable. */
  version(): Promise<string | undefined>;

  /** Start an agent CLI as a host-native child process under the current user's OS permissions. */
  start(input: AgentStartInput): Promise<AgentResult>;

  /** Cancel a running agent session and its process tree. */
  cancel(sessionId: string): Promise<void>;

  /** Check whether a session is still running. */
  isRunning(sessionId: string): Promise<boolean>;

  /** Validate that the agent's CLI interface is compatible with this adapter. */
  validateInterface(): Promise<{ compatible: boolean; reason?: string }>;
}

export abstract class BaseAgentAdapter implements AgentAdapter {
  abstract readonly kind: AgentKind;
  abstract readonly executablePath: string;
  abstract readonly capabilities: AgentCapabilities;

  abstract detect(): Promise<boolean>;
  abstract version(): Promise<string | undefined>;
  abstract start(input: AgentStartInput): Promise<AgentResult>;
  abstract cancel(sessionId: string): Promise<void>;
  abstract isRunning(sessionId: string): Promise<boolean>;
  abstract validateInterface(): Promise<{ compatible: boolean; reason?: string }>;

  /** Build a non-shell command launch: executable path + argument array. Never concatenates into a shell string. */
  protected buildLaunchArgs(args: ReadonlyArray<string>): ReadonlyArray<string> {
    return [this.executablePath, ...args];
  }
}
