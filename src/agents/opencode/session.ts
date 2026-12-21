/**
 * Made in Zinjira OpenCode session tracker.
 *
 * Wraps an OpenCodeAdapter start result into a durable session record that the
 * orchestrator can monitor and cancel. Does not perform file writes itself —
 * all protected operations route through the approval brokers.
 */

import type { AgentSession } from "../../core/task-types.js";
import type { SqlPersistence } from "../../core/persistence.js";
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

  constructor(
    private adapter: OpenCodeAdapter,
    private persistence?: SqlPersistence,
  ) {}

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
    const finishedAt = new Date();
    const persistedSession: AgentSession = result.nativeSessionId
      ? { ...session, nativeSessionId: result.nativeSessionId }
      : session;
    if (this.persistence) {
      const record = {
        id: persistedSession.id,
        taskId: persistedSession.taskId,
        agent: "opencode" as const,
        executablePath: persistedSession.executablePath,
        nativeSessionId: persistedSession.nativeSessionId,
        version: persistedSession.version,
        cwd: persistedSession.cwd,
        startedAt: persistedSession.startedAt ?? startedAt.toISOString(),
        exitedAt: finishedAt.toISOString(),
        exitCode: result.exitCode ?? undefined,
        terminated: result.terminated,
      };
      const existing = this.persistence.getAgentSessionsForTask(persistedSession.taskId)
        .some((item) => item.id === persistedSession.id);
      if (existing) this.persistence.updateAgentSession(record);
      else this.persistence.createAgentSession(record);
    }
    const tracked: OpenCodeSession = {
      session: persistedSession,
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
