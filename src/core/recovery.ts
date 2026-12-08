/**
 * SpecWeft task recovery.
 *
 * Reconciles interrupted tasks: finds tasks in non-terminal states that may have
 * been left mid-execution (e.g. after a process crash, agent disconnect, or
 * approval timeout) and transitions them to FAILED or returns them for manual
 * review. Never replays a consumed approval — that is handled by the approval layer.
 */

import type { TaskImport } from "./persistence.js";
import { isTerminal } from "./state-machine.js";
import { SqlPersistence } from "./persistence.js";
import { EventHandler } from "./event-handler.js";

export interface RecoveryOptions {
  persistence: SqlPersistence;
  events: EventHandler;
  /** ISO timestamp threshold; tasks updated before this are considered stale. */
  staleThreshold: string;
}

export interface RecoveredTask {
  task: TaskImport;
  previousStatus: string;
  action: "marked-failed" | "left-for-review";
}

export class TaskRecovery {
  private persistence: SqlPersistence;
  private events: EventHandler;
  private staleThreshold: string;

  constructor(options: RecoveryOptions) {
    this.persistence = options.persistence;
    this.events = options.events;
    this.staleThreshold = options.staleThreshold;
  }

  /**
   * Recover interrupted tasks. Tasks in non-terminal states older than the
   * stale threshold are marked FAILED. Terminal tasks are untouched.
   * Consumed approvals are never replayed here.
   */
  async recover(): Promise<RecoveredTask[]> {
    const allTasks = this.persistence.listTasks();
    const now = new Date(this.staleThreshold);
    const recovered: RecoveredTask[] = [];

    for (const task of allTasks) {
      if (isTerminal(task.status)) continue;
      if (new Date(task.updatedAt) >= now) continue;

      const previous = task.status;
      const updated: TaskImport = {
        ...task,
        status: "FAILED",
        updatedAt: now.toISOString(),
        error: `Task recovered after interruption; previous status ${previous}`,
      };
      this.persistence.updateTask(updated);

      await this.events.emit({
        type: "task.recovered",
        taskId: task.id,
        previousStatus: previous,
      });

      recovered.push({
        task: updated,
        previousStatus: previous,
        action: "marked-failed",
      });
    }

    return recovered;
  }

  /**
   * List candidate tasks for manual recovery review (non-terminal, not yet stale).
   */
  candidatesForReview(): TaskImport[] {
    const now = new Date(this.staleThreshold);
    return this.persistence.listTasks().filter(
      (t) => !isTerminal(t.status) && new Date(t.updatedAt) < now,
    );
  }
}
