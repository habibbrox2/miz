/**
 * SpecWeft orchestrator — composition root.
 *
 * All production instances use the same file-backed SQL metadata store and
 * cross-process orchestration state path. sql.js instances are never shared;
 * each operation reloads and updates the SQL snapshot under an OS file lock.
 */
import { dirname, join } from "node:path";
import { SqlPersistence } from "./persistence.js";
import { EventHandler } from "./event-handler.js";
import { TaskManager } from "./task-manager.js";
import { TaskRecovery } from "./recovery.js";
import {
  TaskOrchestrationStore,
  defaultOrchestrationStatePath,
} from "./task-orchestration-store.js";

export interface OrchestratorDependencies {
  persistence: SqlPersistence;
  events: EventHandler;
  taskManager: TaskManager;
  recovery: TaskRecovery;
  orchestrationStore?: TaskOrchestrationStore;
}

export class Orchestrator {
  readonly persistence: SqlPersistence;
  readonly events: EventHandler;
  readonly taskManager: TaskManager;
  readonly recovery: TaskRecovery;
  readonly orchestrationStore?: TaskOrchestrationStore;

  constructor(deps: OrchestratorDependencies) {
    this.persistence = deps.persistence;
    this.events = deps.events;
    this.taskManager = deps.taskManager;
    this.recovery = deps.recovery;
    this.orchestrationStore = deps.orchestrationStore;
  }

  static async create(): Promise<Orchestrator> {
    const statePath = defaultOrchestrationStatePath();
    const persistence = new SqlPersistence({
      dbPath: join(dirname(statePath), "specweft.db"),
    });
    await persistence.init();

    const orchestrationStore = new TaskOrchestrationStore({ statePath });
    await orchestrationStore.recoverExpiredLeases();

    const events = new EventHandler();
    const taskManager = new TaskManager({
      persistence,
      events,
      orchestrationStore,
    });
    const recovery = new TaskRecovery({
      persistence,
      events,
      orchestrationStore,
      staleThreshold: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
    });

    return new Orchestrator({
      persistence,
      events,
      taskManager,
      recovery,
      orchestrationStore,
    });
  }

  async shutdown(): Promise<void> {
    this.persistence.close();
  }
}
