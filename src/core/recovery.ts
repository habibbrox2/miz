/**
 * Made in Zinjira task recovery.
 *
 * Interrupted work is preserved. Recovery never converts an unfinished task
 * into FAILED merely because its timestamp is old, and never replays approvals
 * or previously executed shell commands.
 */
import type { TaskImport } from "./persistence.js";
import { isTerminal } from "./state-machine.js";
import { SqlPersistence } from "./persistence.js";
import { EventHandler } from "./event-handler.js";
import { TaskOrchestrationStore } from "./task-orchestration-store.js";

export interface RecoveryOptions {
  persistence: SqlPersistence;
  events: EventHandler;
  /** ISO timestamp threshold; tasks updated before this are considered stale. */
  staleThreshold: string;
  orchestrationStore?: TaskOrchestrationStore;
}

export interface RecoveredTask {
  task: TaskImport;
  previousStatus: string;
  action: "requeued-for-resume" | "queued" | "left-for-review" | "left-paused-suppressed";
}

export class TaskRecovery {
  private persistence: SqlPersistence;
  private events: EventHandler;
  private staleThreshold: string;
  private orchestrationStore?: TaskOrchestrationStore;

  constructor(options: RecoveryOptions) {
    this.persistence = options.persistence;
    this.events = options.events;
    this.staleThreshold = options.staleThreshold;
    this.orchestrationStore = options.orchestrationStore;
  }

  /**
   * Recover stale tasks without discarding them. A paused task with a verified
   * checkpoint is requeued for deterministic resume; tasks without a checkpoint
   * remain visible for review. Active/ambiguous owners are never displaced.
   */
  async recover(): Promise<RecoveredTask[]> {
    const allTasks = this.persistence.listTasks();
    const threshold = new Date(this.staleThreshold);
    const recovered: RecoveredTask[] = [];

    await this.orchestrationStore?.recoverExpiredLeases();

    for (const task of allTasks) {
      if (isTerminal(task.status)) continue;
      if (new Date(task.updatedAt) >= threshold) continue;

      let action: RecoveredTask["action"] = "left-for-review";
      if (this.orchestrationStore) {
        let entry = await this.orchestrationStore.getQueueEntry(task.id);
        if (!entry) {
          const interrupted = ["IMPLEMENTING", "VERIFYING", "REVIEW_PENDING"].includes(task.status);
          entry = await this.orchestrationStore.enqueue({
            taskId: task.id,
            projectId: task.projectId,
            title: task.title,
            description: task.description,
            status: interrupted ? "paused" : "queued",
          });
        }

        if (entry.status === "paused") {
          const checkpoint = await this.orchestrationStore.getCheckpoint(task.id);
          if (checkpoint) {
            try {
              const requeued = await this.orchestrationStore.requeuePaused(task.id);
              action = requeued.status === "queued" ? "requeued-for-resume" : "left-paused-suppressed";
            } catch {
              // User-stopped session: leave paused rather than resurrecting it.
              action = "left-paused-suppressed";
            }
          }
        } else if (entry.status === "queued") {
          action = "queued";
        }
      }

      await this.events.emit({
        type: "task.recovered",
        taskId: task.id,
        previousStatus: task.status,
      });

      recovered.push({
        task,
        previousStatus: task.status,
        action,
      });
    }

    return recovered;
  }

  /** List candidate tasks for manual recovery review (non-terminal, stale). */
  candidatesForReview(): TaskImport[] {
    const threshold = new Date(this.staleThreshold);
    return this.persistence.listTasks().filter(
      (task) => !isTerminal(task.status) && new Date(task.updatedAt) < threshold,
    );
  }
}
