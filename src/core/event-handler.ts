/**
 * Made in Zinjira event handler.
 *
 * Simple in-process event bus for task lifecycle events. Used by the orchestrator
 * to decouple state transitions from side effects (logging, notifications, UI updates).
 */

export type TaskEvent =
  | { type: "task.created"; taskId: string; projectId: string }
  | { type: "task.status.changed"; taskId: string; from: string; to: string }
  | { type: "task.cancelled"; taskId: string; reason?: string }
  | { type: "task.failed"; taskId: string; error: string }
  | { type: "task.recovered"; taskId: string; previousStatus: string }
  | { type: "blueprint.attached"; taskId: string; blueprintVersion: string }
  | { type: "workspace.created"; taskId: string; workspacePath: string }
  | { type: "agent.session.started"; taskId: string; sessionId: string; agent: string }
  | { type: "agent.session.ended"; taskId: string; sessionId: string; exitCode: number | null }
  | { type: "approval.requested"; taskId: string; approvalId: string; operation: string }
  | { type: "approval.decided"; taskId: string; approvalId: string; decision: string };

export type TaskEventListener = (event: TaskEvent) => void | Promise<void>;

export class EventHandler {
  private listeners = new Map<string, Set<TaskEventListener>>();

  on(eventType: TaskEvent["type"], listener: TaskEventListener): void {
    let set = this.listeners.get(eventType);
    if (!set) {
      set = new Set();
      this.listeners.set(eventType, set);
    }
    set.add(listener);
  }

  off(eventType: TaskEvent["type"], listener: TaskEventListener): void {
    this.listeners.get(eventType)?.delete(listener);
  }

  async emit(event: TaskEvent): Promise<void> {
    const set = this.listeners.get(event.type);
    if (!set) return;
    await Promise.all([...set].map((listener) => listener(event)));
  }

  listenerCount(eventType: TaskEvent["type"]): number {
    return this.listeners.get(eventType)?.size ?? 0;
  }
}
