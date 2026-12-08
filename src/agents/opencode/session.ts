/**
 * SpecWeft OpenCode session tracker.
 *
 * Wraps an OpenCodeAdapter start result into a durable session record that the
 * orchestrator can monitor and cancel. Does not perform file writes itself —
 * all protected operations route through the approval brokers.
 */

import type { AgentSession } from "../../core/task-types.js";
import { OpenCodeAdapter } from "./adapter.js";
import type { AgentResult } from "../base.js";

export interface OpenCodeSession {
  readonly session: AgentSession;
  readonly adapter: OpenCodeAdapter;
  readonly startedAt: Date;
  /** Latest adapter result, updated when the process ends. */
  readonly lastResult: AgentResult | null;
}

export class OpenCodeSessionTracker {
  private sessions = new Map<string, OpenCodeSession>();

  constructor(private adapter: OpenCodeAdapter) {}

  async create(
    session: AgentSession,
    taskBrief: string,
    cwd: string,
    timeoutMs: number,
  ): Promise<{ session: OpenCodeSession; result: AgentResult }> {
    const result = await this.adapter.start({
      session,
      taskBrief,
      workingDirectory: cwd,
      timeoutMs,
    });

    const startedAt = new Date();
    const tracked: OpenCodeSession = {
      session,
      adapter: this.adapter,
      startedAt,
      lastResult: result,
    };
    this.sessions.set(session.id, tracked);

    return { session: tracked, result };
  }

  get(sessionId: string): OpenCodeSession | undefined {
    return this.sessions.get(sessionId);
  }

  list(): OpenCodeSession[] {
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
