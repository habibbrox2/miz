/**
 * Made in Zinjira core task types.
 *
 * Shared, schema-free type definitions for tasks, projects, and agent sessions.
 * These are the canonical domain types used by the orchestrator, adapters,
 * workspace, approval, and policy layers.
 */

export type TaskId = string & { readonly __brand: unique symbol };
export type ProjectId = string & { readonly __brand: unique symbol };
export type AgentSessionId = string & { readonly __brand: unique symbol };
export type ApprovalId = string & { readonly __brand: unique symbol };

export type TaskClassification = "small" | "medium" | "complex" | "critical";

export type TaskStatus =
  | "CREATED"
  | "ANALYZING"
  | "BLUEPRINT_PENDING"
  | "BLUEPRINT_APPROVED"
  | "WORKSPACE_READY"
  | "IMPLEMENTATION_PENDING"
  | "IMPLEMENTING"
  | "VERIFICATION_PENDING"
  | "VERIFYING"
  | "REVIEW_PENDING"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED";

export type TaskPriority = "low" | "normal" | "high";

export interface Project {
  readonly id: ProjectId;
  /** Canonical absolute path to the approved project root. */
  readonly rootPath: string;
  readonly name: string;
  readonly description?: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface Task {
  readonly id: TaskId;
  readonly projectId: ProjectId;
  readonly title: string;
  readonly description: string;
  readonly classification: TaskClassification;
  readonly status: TaskStatus;
  readonly priority: TaskPriority;
  /** ISO timestamp the task was created. */
  readonly createdAt: string;
  /** ISO timestamp the task was last updated. */
  readonly updatedAt: string;
  /** Optional blueprint content hash once a blueprint is attached. */
  readonly blueprintHash?: string;
  /** Number of Planner invocations (0 or 1 per usage-limits policy). */
  readonly plannerInvocations: number;
  /** Optional Reviewer invocation count. */
  readonly reviewerInvocations?: number;
  /** Error message if status is FAILED. */
  readonly error?: string;
}

export interface AgentSession {
  readonly id: AgentSessionId;
  readonly taskId: TaskId;
  /** One of: "opencode" | "codex" | "claude". */
  readonly agent: "opencode" | "codex" | "claude";
  readonly executablePath: string;
  readonly version?: string;
  /** Native session/thread ID returned by the selected CLI (distinct from Made in Zinjira id). */
  readonly nativeSessionId?: string;
  readonly cwd: string;
  readonly startedAt?: string;
  readonly exitedAt?: string;
  readonly exitCode?: number;
  readonly terminated?: boolean;
}

export interface CreateTaskInput {
  readonly projectId: ProjectId;
  readonly title: string;
  readonly description: string;
  readonly classification?: TaskClassification;
  readonly priority?: TaskPriority;
}

export interface TaskFilter {
  readonly status?: TaskStatus;
  readonly projectId?: ProjectId;
  readonly classification?: TaskClassification;
}
