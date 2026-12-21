/**
 * Made in Zinjira shared task workspace contract.
 *
 * Per docs/specifications/complete-mvp-implementation-master-instruction.md §6.E (§272-281)
 * and docs/architecture/task-workspace-and-brokers.md.
 *
 * Each task receives a unique, isolated workspace. Task data is kept separate
 * from the original project. One task cannot access another task's workspace
 * unless explicitly authorized.
 */

export type WorkspaceId = string & { readonly __brand: unique symbol };

/**
 * Standard workspace layout under runtime/tasks/<task-id>/:
 *
 *   input/          — immutable task inputs and approved read-only snapshots
 *   workspace/      — agent-writable scratch area
 *   output/         — candidate artifacts
 *   approvals/      — broker-managed metadata, not agent-writable
 *   logs/           — metadata-only events
 *   evidence/       — test output and verification manifests
 *   review/         — optional reviewer findings
 *   blueprint.json  — approved blueprint
 *   task.json       — task metadata
 *   execution-state.json — current execution state
 *   agent-session.json   — active agent session record
 */
export interface WorkspaceLayout {
  readonly taskId: string;
  readonly root: string; // runtime/tasks/<task-id>
  readonly input: string;
    // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  readonly workspace: string;
  readonly output: string;
  readonly approvals: string;
  readonly logs: string;
  readonly evidence: string;
  readonly review: string;
  readonly taskJson: string;
  readonly blueprintJson: string;
  readonly executionStateJson: string;
  readonly agentSessionJson: string;
}

/** Workspace lifecycle stage. */
export type WorkspaceStage =
  | "created"
  | "inputs-staged"
  | "agent-running"
  | "outputs-collected"
  | "promoted"
  | "retained"
  | "destroyed";

export interface WorkspaceRecord {
  readonly taskId: string;
  readonly stage: WorkspaceStage;
  readonly createdAt: string;
  readonly lastAccessedAt: string;
  readonly cleanupAuthorized: boolean;
  readonly retentionPolicyId?: string;
}
