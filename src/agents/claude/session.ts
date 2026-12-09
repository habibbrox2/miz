/**
 * SpecWeft Claude session tracker.
 *
 * Wraps a ClaudeAdapter start result into a durable session record that the
 * orchestrator can monitor and cancel. Claude runs as an optional diff-only
 * Reviewer — receives only the task Git diff and directly relevant context,
 * reports findings with severity/file/line/impact/remediation. No file edits,
 * no implementation commands, no Git state changes. All protected operations
 * route through the approval brokers.
 */

import type { AgentSession } from "../../core/task-types.js";
import { ClaudeAdapter } from "./adapter.js";
import type { AgentResult } from "../base.js";

export interface ClaudeSession {
  readonly session: AgentSession;
  readonly adapter: ClaudeAdapter;
  readonly startedAt: Date;
  /** Latest adapter result, updated when the process ends. */
  readonly lastResult: AgentResult | null;
}

export class ClaudeSessionTracker {
  private sessions = new Map<string, ClaudeSession>();

  constructor(private adapter: ClaudeAdapter) {}

  async create(
    session: AgentSession,
    taskBrief: string,
    cwd: string,
    timeoutMs: number,
  ): Promise<{ session: ClaudeSession; result: AgentResult }> {
    const result = await this.adapter.start({
      session,
      taskBrief,
      workingDirectory: cwd,
      timeoutMs,
    });

    const startedAt = new Date();
    const tracked: ClaudeSession = {
      session,
      adapter: this.adapter,
      startedAt,
      lastResult: result,
    };
    this.sessions.set(session.id, tracked);

    return { session: tracked, result };
  }

  get(sessionId: string): ClaudeSession | undefined {
    return this.sessions.get(sessionId);
  }

  list(): ClaudeSession[] {
    return [...this.sessions.values()];
  }

  async cancel(sessionId: string): Promise<boolean> {
    const s = this.sessions.get(sessionId);
    if (!s) return false;
    await this.adapter.cancel(sessionId);
    return true;
  }

  async isRunning(sessionId: string): Promise<boolean> {
    return this.adapter.isRunning(sessionId);
  }
}
