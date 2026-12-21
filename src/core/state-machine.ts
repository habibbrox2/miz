/**
 * Made in Zinjira task state machine.
 *
 * Implements the lifecycle states from docs/specifications/complete-mvp-implementation-master-instruction.md §6.B:
 *
 *   CREATED -> ANALYZING -> BLUEPRINT_PENDING -> BLUEPRINT_APPROVED ->
 *   WORKSPACE_READY -> IMPLEMENTATION_PENDING -> IMPLEMENTING ->
 *   VERIFICATION_PENDING -> VERIFYING -> REVIEW_PENDING -> COMPLETED
 *
 * Any failed prerequisite, denial, timeout, or cancellation transitions to PAUSED
 * / FAILED / CANCELLED. Invalid transitions are rejected.
 */

import type { TaskStatus } from "./task-types.js";
export type { TaskStatus };

/** Every state the task machine may occupy. */
export type TaskState = TaskStatus;

/**
 * Valid outgoing transitions keyed by current state.
 * The map is exhaustive: any transition not listed here is invalid and rejected.
 */
export const VALID_TRANSITIONS: ReadonlyMap<TaskStatus, ReadonlySet<TaskStatus | PausedState>> = new Map([
  ["CREATED", new Set(["ANALYZING", "CANCELLED", "FAILED"])],
  ["ANALYZING", new Set(["BLUEPRINT_PENDING", "PAUSED", "FAILED", "CANCELLED"])],
  ["BLUEPRINT_PENDING", new Set(["BLUEPRINT_APPROVED", "BLUEPRINT_PENDING", "FAILED", "CANCELLED"])],
  ["BLUEPRINT_APPROVED", new Set(["WORKSPACE_READY", "FAILED", "CANCELLED"])],
  ["WORKSPACE_READY", new Set(["IMPLEMENTATION_PENDING", "FAILED", "CANCELLED"])],
  ["IMPLEMENTATION_PENDING", new Set(["IMPLEMENTING", "FAILED", "CANCELLED"])],
  ["IMPLEMENTING", new Set(["VERIFICATION_PENDING", "PAUSED", "FAILED", "CANCELLED"])],
  ["VERIFICATION_PENDING", new Set(["VERIFYING", "FAILED", "CANCELLED"])],
  ["VERIFYING", new Set(["REVIEW_PENDING", "COMPLETED", "FAILED", "CANCELLED"])],
  ["REVIEW_PENDING", new Set(["COMPLETED", "FAILED", "CANCELLED"])],
  ["COMPLETED", new Set()], // terminal
  ["FAILED", new Set()], // terminal
  ["CANCELLED", new Set()], // terminal
]);

/** PAUSED is not a TaskStatus in the master list but is used internally as a holding state. */
export type PausedState = "PAUSED";

/** Result of a transition attempt. */
export interface TransitionResult {
  readonly ok: boolean;
  /** Next state when ok === true. */
  readonly nextState?: TaskStatus | PausedState;
  /** Human-readable reason when ok === false. */
  readonly reason?: string;
}

/**
 * Attempt a state transition. Returns ok=false with a reason for any invalid
 * transition. Never mutates the caller's state.
 */
export function transition(
  currentState: TaskStatus,
  nextState: TaskStatus,
): TransitionResult {
  const allowed = VALID_TRANSITIONS.get(currentState);
  if (!allowed) {
    return { ok: false, reason: `Unknown current state: ${currentState}` };
  }
  if (!allowed.has(nextState)) {
    return {
      ok: false,
      reason: `Invalid transition from ${currentState} to ${nextState}`,
    };
  }
  return { ok: true, nextState };
}

/** Check whether a state is terminal (no outgoing transitions). */
export function isTerminal(state: TaskStatus): boolean {
  const allowed = VALID_TRANSITIONS.get(state);
  return allowed ? allowed.size === 0 : false;
}

/** Check whether a state is terminal including PAUSED holding states. */
export function isTerminalOrPaused(state: TaskStatus | PausedState): boolean {
  if (state === "PAUSED") return true;
  return isTerminal(state);
}

/** All valid states, for iteration and schema generation. */
export const ALL_STATES: ReadonlySet<TaskStatus> = new Set(
  VALID_TRANSITIONS.keys(),
);
