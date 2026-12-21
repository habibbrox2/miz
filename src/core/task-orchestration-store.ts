/**
 * Persistent, cross-process task queue and execution-lease store.
 *
 * This store intentionally does not share sql.js Database instances between
 * stdio MCP processes. Every operation reloads the JSON snapshot while holding
 * an exclusive-create lock file; writes use atomic replacement.
 */
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { withCrossProcessFileLock } from "./cross-process-lock.js";

export type QueueStatus = "queued" | "active" | "paused" | "completed" | "cancelled";
export type CheckpointStatus = "active" | "switch-pending" | "paused";

export interface QueueEntry {
  readonly sequence: number;
  readonly taskId: string;
  readonly projectId: string;
  readonly title: string;
  readonly description: string;
  readonly requestedBySessionId?: string;
  readonly status: QueueStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly ownerSessionId?: string;
  readonly lockToken?: string;
  readonly checkpointHash?: string;
  readonly autoResumeEligible?: boolean;
}

export interface ProjectExecutionLock {
  readonly projectId: string;
  readonly taskId: string;
  readonly ownerSessionId: string;
  readonly ownerPid: number;
  readonly ownerStartedAt: string;
  readonly token: string;
  readonly acquiredAt: string;
  readonly heartbeatAt: string;
  readonly expiresAt: string;
}

export interface CheckpointInput {
  readonly taskId: string;
  readonly projectId: string;
  readonly userRequest: string;
  readonly specificationHash?: string;
  readonly completedSteps: readonly string[];
  readonly remainingSteps: readonly string[];
  readonly nextAction: string;
  readonly changedFiles: readonly string[];
  readonly git: {
    readonly branch?: string;
    readonly head?: string;
  };
  readonly tests: readonly {
    readonly command: string;
    readonly result: "passed" | "failed" | "skipped" | "running";
    readonly summary?: string;
  }[];
  readonly knownBlockers: readonly string[];
  readonly agent: {
    readonly kind?: "opencode" | "codex" | "claude";
    readonly sessionId?: string;
    readonly model?: string;
    readonly provider?: string;
  };
}

export interface TaskCheckpoint extends CheckpointInput {
  readonly schemaVersion: 1;
  readonly status: CheckpointStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly resumeAcknowledgedAt?: string;
  readonly integritySha256: string;
}

/** Default budget used by recovery paths that have no caller-supplied bound. */
const AUTO_RESUME_ATTEMPT_LIMIT = 3;

interface OrchestrationState {
  schemaVersion: 1;
  nextSequence: number;
  queue: QueueEntry[];
  locks: Record<string, ProjectExecutionLock>;
  checkpoints: Record<string, TaskCheckpoint>;
  /** Sessions where the user stopped execution; auto-resume nudges stay off until a real user prompt. */
  autoResumeSuppressedSessions?: Record<string, string>;
  /** Delivered auto-resume attempts per task. Reset by a real user prompt. */
  resumeAttemptCounts?: Record<string, number>;
}

export interface TaskOrchestrationStoreOptions {
  readonly statePath: string;
  readonly lockTimeoutMs?: number;
  readonly staleFileLockMs?: number;
  readonly defaultLeaseMs?: number;
  readonly now?: () => number;
  readonly isProcessAlive?: (pid: number) => boolean;
}

export class OrchestrationStoreError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
    this.name = "OrchestrationStoreError";
  }
}

const EMPTY_STATE = (): OrchestrationState => ({
  schemaVersion: 1,
  nextSequence: 1,
  queue: [],
  locks: {},
  checkpoints: {},
});

function stableCheckpointPayload(
  checkpoint: Omit<TaskCheckpoint, "integritySha256">,
): string {
  return JSON.stringify(checkpoint);
}

function checkpointHash(
  checkpoint: Omit<TaskCheckpoint, "integritySha256">,
): string {
  return createHash("sha256").update(stableCheckpointPayload(checkpoint)).digest("hex");
}

function defaultProcessIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ESRCH") return false;
    // EPERM and unknown failures are ambiguous: fail closed.
    return true;
  }
}

export function defaultOrchestrationStatePath(): string {
  const root =
    process.env.LOCALAPPDATA ||
    process.env.XDG_STATE_HOME ||
    path.join(os.homedir(), ".local", "state");
  const current = path.join(root, "miz", "state", "orchestration.json");
  const legacyPaths = [
    path.join(root, "made-in-zinjira", "state", "orchestration.json"),
    path.join(root, "SpecWeft", "state", "orchestration.json"),
  ];
  // Reuse an existing legacy state file so upgrades keep queue history.
  if (!fs.existsSync(current)) {
    const legacy = legacyPaths.find((candidate) => fs.existsSync(candidate));
    if (legacy) return legacy;
  }
  return current;
}

/**
 * Resolve the SQL metadata database path next to the orchestration state.
 * Uses the MIZ file name, with a read-compatible fallback to the legacy
 * Made in Zinjira or SpecWeft database when only an old file exists.
 */
export function defaultPersistenceDbPath(statePath: string): string {
  const directory = path.dirname(statePath);
  const current = path.join(directory, "miz.db");
  const legacyPaths = [
    path.join(directory, "made-in-zinjira.db"),
    path.join(directory, "specweft.db"),
  ];
  if (!fs.existsSync(current)) {
    const legacy = legacyPaths.find((candidate) => fs.existsSync(candidate));
    if (legacy) return legacy;
  }
  return current;
}

export class TaskOrchestrationStore {
  private readonly lockPath: string;
  private readonly lockTimeoutMs: number;
  private readonly staleFileLockMs: number;
  private readonly defaultLeaseMs: number;
  private readonly now: () => number;
  private readonly isProcessAlive: (pid: number) => boolean;

  constructor(options: TaskOrchestrationStoreOptions) {
    if (!path.isAbsolute(options.statePath)) {
      throw new OrchestrationStoreError("State path must be absolute", "INVALID_STATE_PATH");
    }
    this.statePath = path.resolve(options.statePath);
    this.lockPath = `${this.statePath}.lock`;
    this.lockTimeoutMs = options.lockTimeoutMs ?? 10_000;
    this.staleFileLockMs = options.staleFileLockMs ?? 30_000;
    this.defaultLeaseMs = options.defaultLeaseMs ?? 30_000;
    this.now = options.now ?? Date.now;
    this.isProcessAlive = options.isProcessAlive ?? defaultProcessIsAlive;
  }

  readonly statePath: string;

  async enqueue(input: {
    taskId: string;
    projectId: string;
    title: string;
    description: string;
    requestedBySessionId?: string;
    status?: QueueStatus;
  }): Promise<QueueEntry> {
    return this.mutate((state) => {
      const existing = state.queue.find((item) => item.taskId === input.taskId);
      if (existing) return existing;
      const now = new Date(this.now()).toISOString();
      const entry: QueueEntry = {
        sequence: state.nextSequence++,
        taskId: input.taskId,
        projectId: input.projectId,
        title: input.title,
        description: input.description,
        requestedBySessionId: input.requestedBySessionId,
        status: input.status ?? "queued",
        createdAt: now,
        updatedAt: now,
      };
      state.queue.push(entry);
      return entry;
    });
  }

  async getQueueEntry(taskId: string): Promise<QueueEntry | undefined> {
    return this.read((state) => state.queue.find((item) => item.taskId === taskId));
  }

  async getAutoResumeAttempts(taskId: string): Promise<number> {
    return this.read((state) => state.resumeAttemptCounts?.[taskId] ?? 0);
  }

  async incrementAutoResumeAttempts(taskId: string): Promise<number> {
    return this.mutate((state) => {
      state.resumeAttemptCounts ??= {};
      state.resumeAttemptCounts[taskId] = (state.resumeAttemptCounts[taskId] ?? 0) + 1;
      return state.resumeAttemptCounts[taskId];
    });
  }

  async setAutoResumeEligible(taskId: string, eligible = true): Promise<boolean> {
    return this.mutate((state) => {
      const entry = state.queue.find((item) => item.taskId === taskId);
      if (!entry) return false;
      this.replaceQueueEntry(state, entry, {
        autoResumeEligible: eligible,
        updatedAt: new Date(this.now()).toISOString(),
      });
      return true;
    });
  }

  async markAutoResumeEligible(taskId: string): Promise<boolean> {
    return this.setAutoResumeEligible(taskId, true);
  }

  async clearAutoResumeEligible(taskId: string): Promise<boolean> {
    return this.setAutoResumeEligible(taskId, false);
  }

  async isAutoResumeEligible(taskId: string): Promise<boolean> {
    return this.read((state) => state.queue.find((item) => item.taskId === taskId)?.autoResumeEligible === true);
  }


  /** Durably disables automatic resume nudges for a session until the user prompts again. */
  async suppressAutoResumeForSession(sessionId: string): Promise<void> {
    await this.mutate((state) => {
      state.autoResumeSuppressedSessions ??= {};
      state.autoResumeSuppressedSessions[sessionId] = new Date(this.now()).toISOString();
    });
  }

  async isAutoResumeSuppressed(sessionId: string): Promise<boolean> {
    return this.read((state) => !!state.autoResumeSuppressedSessions?.[sessionId]);
  }

  /** A real user prompt re-enables auto-resume and grants a fresh attempt budget. */
  async clearAutoResumeSuppression(sessionId: string): Promise<void> {
    await this.mutate((state) => {
      if (state.autoResumeSuppressedSessions) delete state.autoResumeSuppressedSessions[sessionId];
      for (const entry of state.queue) {
        if (entry.requestedBySessionId !== sessionId) continue;
        if (state.resumeAttemptCounts) delete state.resumeAttemptCounts[entry.taskId];
      }
    });
  }

  async pauseQueuedTask(taskId: string): Promise<boolean> {
    return this.mutate((state) => {
      const entry = state.queue.find((item) => item.taskId === taskId);
      if (!entry || entry.status !== "queued") return false;
      this.replaceQueueEntry(state, entry, {
        status: "paused",
        updatedAt: new Date(this.now()).toISOString(),
        ownerSessionId: undefined,
        lockToken: undefined,
      });
      return true;
    });
  }

  /** Clears stop suppression for the task's session, resetting only this task's budgets. */
  async clearAutoResumeSuppressionForTask(taskId: string): Promise<void> {
    await this.mutate((state) => {
      const entry = state.queue.find((item) => item.taskId === taskId);
      if (entry?.requestedBySessionId && state.autoResumeSuppressedSessions) {
        delete state.autoResumeSuppressedSessions[entry.requestedBySessionId];
      }
      if (state.resumeAttemptCounts) delete state.resumeAttemptCounts[taskId];
    });
  }

  async listQueue(filter?: {
    projectId?: string;
    status?: QueueStatus;
  }): Promise<QueueEntry[]> {
    return this.read((state) =>
      state.queue
        .filter((item) => !filter?.projectId || item.projectId === filter.projectId)
        .filter((item) => !filter?.status || item.status === filter.status)
        .sort((a, b) => a.sequence - b.sequence),
    );
  }

  async claimNext(input: {
    projectId: string;
    ownerSessionId: string;
    ownerPid: number;
    leaseMs?: number;
    /** When set, auto-resume-budget-exhausted tasks are skipped by this claim. */
    maxAutoResumeAttempts?: number;
  }): Promise<{ entry: QueueEntry; lock: ProjectExecutionLock } | undefined> {
    if (!input.ownerSessionId.trim() || !Number.isInteger(input.ownerPid) || input.ownerPid <= 0) {
      throw new OrchestrationStoreError("A valid owner session and process ID are required", "INVALID_OWNER");
    }
    return this.mutate((state) => {
      const nowMs = this.now();
      const now = new Date(nowMs).toISOString();
      const currentLock = state.locks[input.projectId];

      if (currentLock) {
        const expired = Date.parse(currentLock.expiresAt) <= nowMs;
        if (!expired) return undefined;
        // Expiry alone is not proof that the previous worker stopped. Keep the
        // project locked while its PID is alive or its status is ambiguous.
        // PID reuse can conservatively block progress, but cannot create two writers.
        if (this.isProcessAlive(currentLock.ownerPid)) return undefined;
        // Only a confirmed-absent owner permits reclaiming the lease. Reclaiming
        // invalidates the old fencing token; protected stale mutations are rejected.
        const interrupted = state.queue.find((item) => item.taskId === currentLock.taskId);
        const checkpoint = state.checkpoints[currentLock.taskId];
        if (interrupted?.status === "active") {
          this.replaceQueueEntry(state, interrupted, {
            // A verified checkpoint can safely resume at the head of FIFO.
            // Without one, require explicit user review before requeueing.
            // Budget-exhausted tasks park as paused instead of re-executing
            // on every recovery cycle beyond the auto-resume bound.
            status: checkpoint && (state.resumeAttemptCounts?.[interrupted.taskId] ?? 0) < AUTO_RESUME_ATTEMPT_LIMIT ? "queued" : "paused",
            updatedAt: now,
            ownerSessionId: undefined,
            lockToken: undefined,
          });
        }
        if (checkpoint) {
          state.checkpoints[currentLock.taskId] = this.makeCheckpoint({
            ...this.withoutCheckpointIntegrity(checkpoint),
            status: "paused",
            updatedAt: now,
          });
        }
        delete state.locks[input.projectId];
      }

      // A suppressed session's queued tasks are skipped (not claimed by other
      // sessions): the user stopped that session's work. They stay queued
      // behind no one — later sessions' tasks remain claimable.
      const next = state.queue
        .filter((item) => item.projectId === input.projectId && item.status === "queued")
        .filter((item) => !item.requestedBySessionId || !state.autoResumeSuppressedSessions?.[item.requestedBySessionId])
        .filter((item) => input.maxAutoResumeAttempts === undefined ||
          (state.resumeAttemptCounts?.[item.taskId] ?? 0) < input.maxAutoResumeAttempts)
        .sort((a, b) => a.sequence - b.sequence)[0];
      if (!next) return undefined;

      const token = randomUUID();
      const leaseMs = Math.max(5_000, Math.min(input.leaseMs ?? this.defaultLeaseMs, 10 * 60_000));
      const lock: ProjectExecutionLock = {
        projectId: input.projectId,
        taskId: next.taskId,
        ownerSessionId: input.ownerSessionId,
        ownerPid: input.ownerPid,
        ownerStartedAt: new Date(nowMs - process.uptime() * 1000).toISOString(),
        token,
        acquiredAt: now,
        heartbeatAt: now,
        expiresAt: new Date(nowMs + leaseMs).toISOString(),
      };
      const claimed = this.replaceQueueEntry(state, next, {
        status: "active",
        updatedAt: now,
        ownerSessionId: input.ownerSessionId,
        lockToken: token,
      });
      state.locks[input.projectId] = lock;
      // Attempt counts intentionally survive claiming: an auto-resume cycle
      // (reserve -> prompt -> claim) must accumulate toward the bound. Only a
      // real user prompt (clearAutoResumeSuppression) grants a fresh budget.
      return { entry: claimed, lock };
    });
  }

  async heartbeat(input: {
    projectId: string;
    taskId: string;
    ownerSessionId: string;
    lockToken: string;
    leaseMs?: number;
  }): Promise<ProjectExecutionLock> {
    return this.mutate((state) => {
      const lock = this.requireLock(state, input);
      const nowMs = this.now();
      if (Date.parse(lock.expiresAt) <= nowMs) {
        throw new OrchestrationStoreError("Execution lease has expired; reacquisition is required", "LEASE_EXPIRED");
      }
      const now = new Date(nowMs).toISOString();
      const leaseMs = Math.max(5_000, Math.min(input.leaseMs ?? this.defaultLeaseMs, 10 * 60_000));
      const updated: ProjectExecutionLock = {
        ...lock,
        heartbeatAt: now,
        expiresAt: new Date(nowMs + leaseMs).toISOString(),
      };
      state.locks[input.projectId] = updated;
      return updated;
    });
  }

  async release(input: {
    projectId: string;
    taskId: string;
    ownerSessionId: string;
    lockToken: string;
    outcome: "completed" | "paused" | "queued";
  }): Promise<QueueEntry> {
    return this.mutate((state) => {
      // A lease owner may release its exact still-current fencing token after
      // expiry. If another worker reclaimed it, the token has already changed.
      this.requireLock(state, input, true);
      const entry = state.queue.find((item) => item.taskId === input.taskId);
      if (!entry) throw new OrchestrationStoreError("Queue entry not found", "QUEUE_ENTRY_NOT_FOUND");
      const now = new Date(this.now()).toISOString();
      const updated = this.replaceQueueEntry(state, entry, {
        status: input.outcome,
        updatedAt: now,
        ownerSessionId: undefined,
        lockToken: undefined,
        ...(input.outcome === "completed" ? { autoResumeEligible: false } : {}),
      });
      delete state.locks[input.projectId];
      if (input.outcome === "completed") {
        if (state.resumeAttemptCounts) delete state.resumeAttemptCounts[input.taskId];
      }
      const checkpoint = state.checkpoints[input.taskId];
      if (checkpoint && input.outcome !== "completed") {
        state.checkpoints[input.taskId] = this.makeCheckpoint({
          ...this.withoutCheckpointIntegrity(checkpoint),
          status: "paused",
          updatedAt: now,
        });
      }
      return updated;
    });
  }

  async saveCheckpoint(input: CheckpointInput & {
    ownerSessionId: string;
    lockToken: string;
    status?: CheckpointStatus;
  }): Promise<TaskCheckpoint> {
    return this.mutate((state) => {
      this.requireLock(state, {
        projectId: input.projectId,
        taskId: input.taskId,
        ownerSessionId: input.ownerSessionId,
        lockToken: input.lockToken,
      });
      const now = new Date(this.now()).toISOString();
      const existing = state.checkpoints[input.taskId];
      const checkpoint = this.makeCheckpoint({
        schemaVersion: 1,
        status: input.status ?? "active",
        taskId: input.taskId,
        projectId: input.projectId,
        userRequest: input.userRequest,
        specificationHash: input.specificationHash,
        completedSteps: [...input.completedSteps],
        remainingSteps: [...input.remainingSteps],
        nextAction: input.nextAction,
        changedFiles: [...input.changedFiles],
        git: { ...input.git },
        tests: input.tests.map((test) => ({ ...test })),
        knownBlockers: [...input.knownBlockers],
        agent: { ...input.agent },
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        resumeAcknowledgedAt: existing?.resumeAcknowledgedAt,
      });
      state.checkpoints[input.taskId] = checkpoint;
      const entry = state.queue.find((item) => item.taskId === input.taskId);
      if (entry) {
        this.replaceQueueEntry(state, entry, {
          updatedAt: now,
          checkpointHash: checkpoint.integritySha256,
        });
      }
      return checkpoint;
    });
  }

  async prepareModelSwitch(input: CheckpointInput & {
    ownerSessionId: string;
    lockToken: string;
  }): Promise<TaskCheckpoint> {
    return this.saveCheckpoint({ ...input, status: "switch-pending" });
  }

  async acknowledgeResume(input: {
    projectId: string;
    taskId: string;
    ownerSessionId: string;
    lockToken: string;
    expectedCheckpointHash: string;
  }): Promise<TaskCheckpoint> {
    return this.mutate((state) => {
      this.requireLock(state, input);
      const current = state.checkpoints[input.taskId];
      if (!current || !["switch-pending", "paused"].includes(current.status)) {
        throw new OrchestrationStoreError("No resumable checkpoint exists for this task", "NO_RESUME_PENDING");
      }
      this.verifyCheckpoint(current);
      if (current.integritySha256 !== input.expectedCheckpointHash) {
        throw new OrchestrationStoreError("Checkpoint changed during model switch", "CHECKPOINT_MISMATCH");
      }
      const now = new Date(this.now()).toISOString();
      const updated = this.makeCheckpoint({
        ...this.withoutCheckpointIntegrity(current),
        status: "active",
        updatedAt: now,
        resumeAcknowledgedAt: now,
      });
      state.checkpoints[input.taskId] = updated;
      return updated;
    });
  }

  async getCheckpoint(taskId: string): Promise<TaskCheckpoint | undefined> {
    return this.read((state) => {
      const checkpoint = state.checkpoints[taskId];
      if (checkpoint) this.verifyCheckpoint(checkpoint);
      return checkpoint;
    });
  }

  async getLockStatus(projectId: string): Promise<ProjectExecutionLock | undefined> {
    return this.read((state) => state.locks[projectId]);
  }

  async hasValidTaskLock(taskId: string): Promise<boolean> {
    return this.read((state) => {
      const entry = state.queue.find((item) => item.taskId === taskId);
      if (!entry || entry.status !== "active" || !entry.lockToken) return false;
      const lock = state.locks[entry.projectId];
      return !!lock && lock.taskId === taskId &&
        lock.token === entry.lockToken && Date.parse(lock.expiresAt) > this.now();
    });
  }

  async ownsTaskLock(input: {
    taskId: string;
    ownerSessionId: string;
    lockToken: string;
  }): Promise<boolean> {
    return this.read((state) => {
      const entry = state.queue.find((item) => item.taskId === input.taskId);
      if (!entry || entry.status !== "active" || entry.lockToken !== input.lockToken) return false;
      const lock = state.locks[entry.projectId];
      return !!lock &&
        lock.taskId === input.taskId &&
        lock.ownerSessionId === input.ownerSessionId &&
        lock.token === input.lockToken &&
        Date.parse(lock.expiresAt) > this.now();
    });
  }

  async recoverExpiredLeases(): Promise<{
    recovered: string[];
    blocked: Array<{ projectId: string; taskId: string; ownerPid: number }>;
  }> {
    return this.mutate((state) => {
      const recovered: string[] = [];
      const blocked: Array<{ projectId: string; taskId: string; ownerPid: number }> = [];
      const nowMs = this.now();
      const now = new Date(nowMs).toISOString();
      for (const [projectId, lock] of Object.entries(state.locks)) {
        if (Date.parse(lock.expiresAt) > nowMs) continue;
        // A live or ambiguous owner blocks automatic takeover. PID reuse can
        // cause a conservative stall, never two concurrent project writers.
        if (this.isProcessAlive(lock.ownerPid)) {
          blocked.push({ projectId, taskId: lock.taskId, ownerPid: lock.ownerPid });
          continue;
        }
        const entry = state.queue.find((item) => item.taskId === lock.taskId);
        const checkpoint = state.checkpoints[lock.taskId];
        if (entry?.status === "active") {
          this.replaceQueueEntry(state, entry, {
            status: checkpoint && (state.resumeAttemptCounts?.[entry.taskId] ?? 0) < AUTO_RESUME_ATTEMPT_LIMIT ? "queued" : "paused",
            updatedAt: now,
            ownerSessionId: undefined,
            lockToken: undefined,
          });
        }
        if (checkpoint) {
          state.checkpoints[lock.taskId] = this.makeCheckpoint({
            ...this.withoutCheckpointIntegrity(checkpoint),
            status: "paused",
            updatedAt: now,
          });
        }
        delete state.locks[projectId];
        recovered.push(lock.taskId);
      }
      return { recovered, blocked };
    });
  }

  async requeuePaused(taskId: string): Promise<QueueEntry> {
    return this.mutate((state) => {
      const entry = state.queue.find((item) => item.taskId === taskId);
      if (!entry || entry.status !== "paused") {
        throw new OrchestrationStoreError("Only paused tasks can be requeued", "TASK_NOT_PAUSED");
      }
      // While the requesting session is user-stopped, refuse to requeue so
      // recovery paths cannot recreate a poison FIFO head. Explicit recovery
      // (queue.requeue tool, manual resume) clears suppression first.
      if (entry.requestedBySessionId && state.autoResumeSuppressedSessions?.[entry.requestedBySessionId]) {
        throw new OrchestrationStoreError("Task's requesting session is user-stopped; auto-resume suppression must be cleared explicitly before requeue", "TASK_SUPPRESSED");
      }
      return this.replaceQueueEntry(state, entry, {
        status: "queued",
        updatedAt: new Date(this.now()).toISOString(),
      });
    });
  }

  async cancelQueuedTask(taskId: string): Promise<boolean> {
    return this.mutate((state) => {
      const entry = state.queue.find((item) => item.taskId === taskId);
      if (!entry) {
        if (Object.values(state.locks).some((lock) => lock.taskId === taskId)) {
          throw new OrchestrationStoreError("Task still owns an execution lease", "ACTIVE_TASK_REQUIRES_EXPLICIT_CANCELLATION");
        }
        return true;
      }
      if (["completed", "cancelled"].includes(entry.status)) return false;
      if (entry.status === "active") {
        throw new OrchestrationStoreError(
          "Active task requires explicit cancellation by the owner/user; it cannot be cancelled as a queued task",
          "ACTIVE_TASK_REQUIRES_EXPLICIT_CANCELLATION",
        );
      }
      this.replaceQueueEntry(state, entry, {
        status: "cancelled",
        updatedAt: new Date(this.now()).toISOString(),
        ownerSessionId: undefined,
        lockToken: undefined,
        autoResumeEligible: false,
      });
      if (state.resumeAttemptCounts) delete state.resumeAttemptCounts[taskId];
      return true;
    });
  }

  async cancelActiveTask(input: {
    projectId: string;
    taskId: string;
    ownerSessionId: string;
    lockToken: string;
  }): Promise<QueueEntry> {
    return this.mutate((state) => {
      const lock = state.locks[input.projectId];
      if (
        !lock ||
        lock.taskId !== input.taskId ||
        lock.ownerSessionId !== input.ownerSessionId ||
        lock.token !== input.lockToken
      ) {
        throw new OrchestrationStoreError(
          "Only the active task's owning session can explicitly cancel it",
          "LOCK_OWNERSHIP_MISMATCH",
        );
      }
      const entry = state.queue.find((item) => item.taskId === input.taskId);
      if (!entry || entry.status !== "active") {
        throw new OrchestrationStoreError("Active queue entry not found", "QUEUE_ENTRY_NOT_FOUND");
      }
      const now = new Date(this.now()).toISOString();
      const cancelled = this.replaceQueueEntry(state, entry, {
        status: "cancelled",
        updatedAt: now,
        ownerSessionId: undefined,
        lockToken: undefined,
        autoResumeEligible: false,
      });
      delete state.locks[input.projectId];
      if (state.resumeAttemptCounts) delete state.resumeAttemptCounts[input.taskId];
      const checkpoint = state.checkpoints[input.taskId];
      if (checkpoint) {
        state.checkpoints[input.taskId] = this.makeCheckpoint({
          ...this.withoutCheckpointIntegrity(checkpoint),
          status: "paused",
          updatedAt: now,
        });
      }
      return cancelled;
    });
  }

  private makeCheckpoint(
    input: Omit<TaskCheckpoint, "integritySha256">,
  ): TaskCheckpoint {
    const payload = { ...input };
    return { ...payload, integritySha256: checkpointHash(payload) };
  }

  private withoutCheckpointIntegrity(
    checkpoint: TaskCheckpoint,
  ): Omit<TaskCheckpoint, "integritySha256"> {
    const { integritySha256: _integritySha256, ...payload } = checkpoint;
    return payload;
  }

  private verifyCheckpoint(checkpoint: TaskCheckpoint): void {
    const expected = checkpointHash(this.withoutCheckpointIntegrity(checkpoint));
    if (expected !== checkpoint.integritySha256) {
      throw new OrchestrationStoreError(
        `Checkpoint integrity validation failed for task ${checkpoint.taskId}`,
        "CHECKPOINT_INTEGRITY_FAILED",
      );
    }
  }

  private requireLock(
    state: OrchestrationState,
    input: {
      projectId: string;
      taskId: string;
      ownerSessionId: string;
      lockToken: string;
    },
    allowExpired = false,
  ): ProjectExecutionLock {
    const lock = state.locks[input.projectId];
    if (
      !lock ||
      lock.taskId !== input.taskId ||
      lock.ownerSessionId !== input.ownerSessionId ||
      lock.token !== input.lockToken
    ) {
      throw new OrchestrationStoreError("Execution lock ownership mismatch", "LOCK_OWNERSHIP_MISMATCH");
    }
    if (!allowExpired && Date.parse(lock.expiresAt) <= this.now()) {
      throw new OrchestrationStoreError("Execution lease has expired", "LEASE_EXPIRED");
    }
    return lock;
  }

  private replaceQueueEntry(
    state: OrchestrationState,
    previous: QueueEntry,
    patch: Partial<QueueEntry>,
  ): QueueEntry {
    const updated = { ...previous, ...patch };
    const index = state.queue.findIndex((item) => item.taskId === previous.taskId);
    state.queue[index] = updated;
    return updated;
  }

  private read<T>(fn: (state: OrchestrationState) => T): Promise<T> {
    return Promise.resolve(this.withFileLock(() => fn(this.loadState())));
  }

  private mutate<T>(fn: (state: OrchestrationState) => T): Promise<T> {
    return Promise.resolve(
      this.withFileLock(() => {
        const state = this.loadState();
        const result = fn(state);
        this.writeState(state);
        return result;
      }),
    );
  }

  private withFileLock<T>(fn: () => T): T {
    this.ensureDirectory();
    try {
      return withCrossProcessFileLock(this.lockPath, fn, {
        timeoutMs: this.lockTimeoutMs,
        staleAfterMs: this.staleFileLockMs,
        now: this.now,
      });
    } catch (error) {
      if (error instanceof Error && error.message.includes("Timed out waiting")) {
        throw new OrchestrationStoreError(
          "Timed out waiting for the shared orchestration lock",
          "STORE_LOCK_TIMEOUT",
        );
      }
      throw error;
    }
  }

  private ensureDirectory(): void {
    const directory = path.dirname(this.statePath);
    fs.mkdirSync(directory, { recursive: true });
    if (process.platform !== "win32") {
      try {
        fs.chmodSync(directory, 0o700);
      } catch {
        // Permission hardening failure is surfaced by file creation/OS ACL checks.
      }
    }
  }

  private loadState(): OrchestrationState {
    if (!fs.existsSync(this.statePath)) return EMPTY_STATE();
    let parsed: unknown;
    try {
      parsed = JSON.parse(fs.readFileSync(this.statePath, "utf8"));
    } catch {
      throw new OrchestrationStoreError("Orchestration state is unreadable or corrupt; refusing to reset", "CORRUPT_STATE");
    }
    if (
      !parsed ||
      typeof parsed !== "object" ||
      (parsed as OrchestrationState).schemaVersion !== 1 ||
      !Array.isArray((parsed as OrchestrationState).queue) ||
      typeof (parsed as OrchestrationState).nextSequence !== "number" ||
      typeof (parsed as OrchestrationState).locks !== "object" ||
      typeof (parsed as OrchestrationState).checkpoints !== "object" ||
      ((parsed as OrchestrationState).autoResumeSuppressedSessions !== undefined &&
        (!((parsed as OrchestrationState).autoResumeSuppressedSessions) || typeof (parsed as OrchestrationState).autoResumeSuppressedSessions !== "object")) ||
      ((parsed as OrchestrationState).resumeAttemptCounts !== undefined &&
        (!((parsed as OrchestrationState).resumeAttemptCounts) || typeof (parsed as OrchestrationState).resumeAttemptCounts !== "object"))
    ) {
      throw new OrchestrationStoreError("Unsupported or invalid orchestration state schema", "INVALID_STATE_SCHEMA");
    }
    const state = parsed as OrchestrationState;
    const isRecord = (value: unknown): value is Record<string, unknown> =>
      typeof value === "object" && value !== null && !Array.isArray(value);
    const isCountMap = (value: unknown): boolean =>
      value === undefined || (isRecord(value) && Object.values(value).every((count) =>
        typeof count === "number" && Number.isInteger(count) && count >= 0));
    if (
      !isRecord(state.autoResumeSuppressedSessions ?? {}) ||
      !isCountMap(state.resumeAttemptCounts) ||
      (state.autoResumeSuppressedSessions !== undefined &&
        !Object.values(state.autoResumeSuppressedSessions).every((value) => typeof value === "string"))
    ) {
      throw new OrchestrationStoreError("Unsupported or invalid orchestration state schema", "INVALID_STATE_SCHEMA");
    }
    for (const checkpoint of Object.values(state.checkpoints)) this.verifyCheckpoint(checkpoint);
    return state;
  }

  private writeState(state: OrchestrationState): void {
    const temporaryPath = `${this.statePath}.${process.pid}.${randomUUID()}.tmp`;
    const fd = fs.openSync(temporaryPath, "wx", 0o600);
    try {
      fs.writeFileSync(fd, JSON.stringify(state, null, 2), "utf8");
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temporaryPath, this.statePath);
    if (process.platform !== "win32") {
      try {
        const directoryFd = fs.openSync(path.dirname(this.statePath), "r");
        try {
          fs.fsyncSync(directoryFd);
        } finally {
          fs.closeSync(directoryFd);
        }
      } catch {
        // Some filesystems do not support directory fsync.
      }
    }
  }
}
