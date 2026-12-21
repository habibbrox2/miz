/**
 * Made in Zinjira task manager.
 *
 * Task CRUD, lifecycle state transitions (via the state machine), and cancellation.
 * Coordinates persistence, event emission, and state validation.
 *
 * Per docs/specifications/complete-mvp-implementation-master-instruction.md §6.B:
 * Task creation, identification, classification, state management, cancellation,
 * error handling, recovery, execution history. Invalid state transitions rejected.
 */

import type { TaskImport } from "./persistence.js";
import { transition, isTerminal, ALL_STATES, type TaskState } from "./state-machine.js";
import { EventHandler } from "./event-handler.js";
import { SqlPersistence } from "./persistence.js";
import { TaskOrchestrationStore } from "./task-orchestration-store.js";

export interface TaskManagerOptions {
  persistence: SqlPersistence;
  events: EventHandler;
  orchestrationStore?: TaskOrchestrationStore;
}

export class TaskManager {
  private persistence: SqlPersistence;
  private events: EventHandler;
  private orchestrationStore?: TaskOrchestrationStore;

  constructor(options: TaskManagerOptions) {
    this.persistence = options.persistence;
    this.events = options.events;
    this.orchestrationStore = options.orchestrationStore;
  }

  async createTask(input: {
    projectId: string;
    title: string;
    description: string;
    classification?: TaskImport["classification"];
    priority?: TaskImport["priority"];
  }): Promise<TaskImport> {
    const now = new Date().toISOString();
    const id = `task_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

    const task: TaskImport = {
      id,
      projectId: input.projectId,
      title: input.title,
      description: input.description,
      classification: input.classification ?? "small",
      status: "CREATED",
      priority: input.priority ?? "normal",
      createdAt: now,
      updatedAt: now,
      blueprintHash: undefined,
      plannerInvocations: 0,
      error: undefined,
    };

    this.persistence.createTask(task);
    // The SQL task record is written first. If the process exits before queue
    // insertion, startup reconciliation can safely add the missing queue entry.
    await this.orchestrationStore?.enqueue({
      taskId: task.id,
      projectId: task.projectId,
      title: task.title,
      description: task.description,
    });
    await this.events.emit({
      type: "task.created",
      taskId: id,
      projectId: input.projectId,
    });
    return task;
  }

  getTask(id: string): TaskImport | undefined {
    return this.persistence.getTask(id);
  }

  listTasks(filter?: { status?: string; projectId?: string }): TaskImport[] {
    return this.persistence.listTasks(filter);
  }

  /**
   * Transition a task to a new status. Rejects invalid transitions.
   * Emits task.status.changed on success.
   */
  async transitionTask(
    id: string,
    nextStatus: TaskImport["status"],
    execution?: { ownerSessionId: string; lockToken: string },
  ): Promise<{ ok: true; task: TaskImport } | { ok: false; reason: string }> {
    const current = this.persistence.getTask(id);
    if (!current) {
      return { ok: false, reason: `Task ${id} not found` };
    }

    if (
      this.orchestrationStore &&
      ["IMPLEMENTING", "COMPLETED", "FAILED"].includes(nextStatus)
    ) {
      if (
        !execution ||
        !(await this.orchestrationStore.ownsTaskLock({
          taskId: id,
          ownerSessionId: execution.ownerSessionId,
          lockToken: execution.lockToken,
        }))
      ) {
        return { ok: false, reason: "A valid project execution lock is required for this implementation transition" };
      }
    }

    const result = transition(current.status, nextStatus);
    if (!result.ok) {
      return { ok: false, reason: result.reason ?? "Invalid transition" };
    }

    const now = new Date().toISOString();
    const updated: TaskImport = { ...current, status: nextStatus, updatedAt: now };

    // Release/fence the writer before persisting a terminal status. If the
    // lease expired, no terminal SQL state is written under a stale owner.
    if (this.orchestrationStore && execution && nextStatus === "COMPLETED") {
      await this.orchestrationStore.release({
        projectId: current.projectId,
        taskId: id,
        ownerSessionId: execution.ownerSessionId,
        lockToken: execution.lockToken,
        outcome: "completed",
      });
    } else if (this.orchestrationStore && execution && nextStatus === "FAILED") {
      await this.orchestrationStore.release({
        projectId: current.projectId,
        taskId: id,
        ownerSessionId: execution.ownerSessionId,
        lockToken: execution.lockToken,
        outcome: "paused",
      });
    }

    this.persistence.updateTask(updated);

    await this.events.emit({
      type: "task.status.changed",
      taskId: id,
      from: current.status,
      to: nextStatus,
    });

    return { ok: true, task: updated };
  }

  /**
   * Cancel a task. Valid from most non-terminal states.
   */
  async cancelTask(id: string, reason?: string): Promise<boolean> {
    const current = this.persistence.getTask(id);
    if (!current) return false;
    if (isTerminal(current.status)) return false;
    if (this.orchestrationStore) {
      const cancelled = await this.orchestrationStore.cancelQueuedTask(id);
      if (!cancelled) return false;
    }

    const now = new Date().toISOString();
    const updated: TaskImport = {
      ...current,
      status: "CANCELLED",
      updatedAt: now,
      error: reason ?? undefined,
    };
    this.persistence.updateTask(updated);

    await this.events.emit({
      type: "task.cancelled",
      taskId: id,
      reason,
    });
    return true;
  }

  /**
   * Explicitly cancel an active task with the current execution fencing token.
   * This is separate from cancelTask(), which only accepts queued/paused tasks.
   */
  async cancelActiveTask(
    id: string,
    execution: { ownerSessionId: string; lockToken: string },
    reason?: string,
  ): Promise<boolean> {
    const current = this.persistence.getTask(id);
    if (!current || isTerminal(current.status) || !this.orchestrationStore) return false;

    await this.orchestrationStore.cancelActiveTask({
      projectId: current.projectId,
      taskId: id,
      ownerSessionId: execution.ownerSessionId,
      lockToken: execution.lockToken,
    });

    const updated: TaskImport = {
      ...current,
      status: "CANCELLED",
      updatedAt: new Date().toISOString(),
      error: reason ?? undefined,
    };
    this.persistence.updateTask(updated);
    await this.events.emit({ type: "task.cancelled", taskId: id, reason });
    return true;
  }

  /**
   * Mark a task as failed with an error message.
   */
  async failTask(
    id: string,
    error: string,
    execution?: { ownerSessionId: string; lockToken: string },
  ): Promise<boolean> {
    const current = this.persistence.getTask(id);
    if (!current) return false;
    if (isTerminal(current.status)) return false;
    if (this.orchestrationStore) {
      if (
        !execution ||
        !(await this.orchestrationStore.ownsTaskLock({
          taskId: id,
          ownerSessionId: execution.ownerSessionId,
          lockToken: execution.lockToken,
        }))
      ) return false;
    }

    const now = new Date().toISOString();
    const updated: TaskImport = {
      ...current,
      status: "FAILED",
      updatedAt: now,
      error,
    };
    if (this.orchestrationStore && execution) {
      await this.orchestrationStore.release({
        projectId: current.projectId,
        taskId: id,
        ownerSessionId: execution.ownerSessionId,
        lockToken: execution.lockToken,
        outcome: "paused",
      });
    }
    this.persistence.updateTask(updated);

    await this.events.emit({
      type: "task.failed",
      taskId: id,
      error,
    });
    return true;
  }

  /**
   * Attach a blueprint content hash to a task.
   */
  async attachBlueprint(
    id: string,
    blueprintVersion: string,
    contentHash: string,
  ): Promise<boolean> {
    const current = this.persistence.getTask(id);
    if (!current) return false;

    const now = new Date().toISOString();
    const updated: TaskImport = {
      ...current,
      blueprintHash: contentHash,
      updatedAt: now,
    };
    this.persistence.updateTask(updated);

    await this.events.emit({
      type: "blueprint.attached",
      taskId: id,
      blueprintVersion,
    });
    return true;
  }

  /**
   * Increment the planner invocation counter. Enforces the 0-or-1 usage-limit rule.
   */
  recordPlannerInvocation(id: string): boolean {
    const current = this.persistence.getTask(id);
    if (!current) return false;
    if (current.plannerInvocations >= 1) return false;

    const now = new Date().toISOString();
    this.persistence.updateTask({
      id,
      plannerInvocations: current.plannerInvocations + 1,
      updatedAt: now,
    });
    return true;
  }

  /**
   * Check whether a state is terminal.
   */
  isTerminal(status: TaskImport["status"]): boolean {
    return isTerminal(status);
  }

  /** All valid task states. */
  get validStates(): ReadonlySet<TaskState> {
    return ALL_STATES;
  }
}
