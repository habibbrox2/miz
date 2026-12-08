/**
 * SpecWeft orchestrator — composition root.
 *
 * Wires together persistence, task manager, event handler, and recovery.
 * This is the entry point for orchestrating SpecWeft tasks; adapters, approval
 * brokers, and the verification engine plug into this surface.
 */

import { SqlPersistence } from "./persistence.js";
import { EventHandler } from "./event-handler.js";
import { TaskManager } from "./task-manager.js";
import { TaskRecovery } from "./recovery.js";

export interface OrchestartorDependencies {
  persistence: SqlPersistence;
  events: EventHandler;
  taskManager: TaskManager;
  recovery: TaskRecovery;
}

export class Orchestrator {
  readonly persistence: SqlPersistence;
  readonly events: EventHandler;
  readonly taskManager: TaskManager;
  readonly recovery: TaskRecovery;

  constructor(deps: OrchestartorDependencies) {
    this.persistence = deps.persistence;
    this.events = deps.events;
    this.taskManager = deps.taskManager;
    this.recovery = deps.recovery;
  }

  static async create(): Promise<Orchestrator> {
    const persistence = new SqlPersistence();
    await persistence.init();

    const events = new EventHandler();
    const taskManager = new TaskManager({ persistence, events });
    const recovery = new TaskRecovery({
      persistence,
      events,
      staleThreshold: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
    });

    return new Orchestrator({ persistence, events, taskManager, recovery });
  }

  async shutdown(): Promise<void> {
    this.persistence.close();
  }
}
