/**
 * Unit tests for the Made in Zinjira task state machine.
 *
 * Covers valid transitions, invalid-transition rejection, and terminal states.
 */

import { describe, it, expect } from "vitest";
import {
  transition,
  isTerminal,
  ALL_STATES,
  type TaskStatus,
} from "../../../src/core/state-machine.js";

const validStates: TaskStatus[] = [
  "CREATED",
  "ANALYZING",
  "BLUEPRINT_PENDING",
  "BLUEPRINT_APPROVED",
  "WORKSPACE_READY",
  "IMPLEMENTATION_PENDING",
  "IMPLEMENTING",
  "VERIFICATION_PENDING",
  "VERIFYING",
  "REVIEW_PENDING",
  "COMPLETED",
  "FAILED",
  "CANCELLED",
];

describe("task state machine", () => {
  it("exposes all documented states", () => {
    for (const s of validStates) {
      expect(ALL_STATES.has(s)).toBe(true);
    }
    expect(ALL_STATES.size).toBe(validStates.length);
  });

  it("allows CREATED -> ANALYZING", () => {
    const r = transition("CREATED", "ANALYZING");
    expect(r.ok).toBe(true);
    expect(r.nextState).toBe("ANALYZING");
  });

  it("allows the full happy path to COMPLETED", () => {
    const path: [TaskStatus, TaskStatus][] = [
      ["CREATED", "ANALYZING"],
      ["ANALYZING", "BLUEPRINT_PENDING"],
      ["BLUEPRINT_PENDING", "BLUEPRINT_APPROVED"],
      ["BLUEPRINT_APPROVED", "WORKSPACE_READY"],
      ["WORKSPACE_READY", "IMPLEMENTATION_PENDING"],
      ["IMPLEMENTATION_PENDING", "IMPLEMENTING"],
      ["IMPLEMENTING", "VERIFICATION_PENDING"],
      ["VERIFICATION_PENDING", "VERIFYING"],
      ["VERIFYING", "REVIEW_PENDING"],
      ["REVIEW_PENDING", "COMPLETED"],
    ] as [TaskStatus, TaskStatus][];
    let current: TaskStatus = "CREATED";
    for (const [, next] of path) {
      const r = transition(current, next);
      expect(r.ok).toBe(true);
      current = r.nextState as TaskStatus;
    }
    expect(current).toBe("COMPLETED");
    expect(isTerminal("COMPLETED")).toBe(true);
  });

  it("rejects backward transitions (e.g. COMPLETED -> CREATED)", () => {
    const r = transition("COMPLETED", "CREATED");
    expect(r.ok).toBe(false);
    expect(r.reason).toContain("Invalid transition");
  });

  it("rejects skipping states (e.g. CREATED -> IMPLEMENTING)", () => {
    const r = transition("CREATED", "IMPLEMENTING");
    expect(r.ok).toBe(false);
    expect(r.reason).toContain("Invalid transition");
  });

  it("treats COMPLETED, FAILED, CANCELLED as terminal", () => {
    expect(isTerminal("COMPLETED")).toBe(true);
    expect(isTerminal("FAILED")).toBe(true);
    expect(isTerminal("CANCELLED")).toBe(true);
    expect(isTerminal("CREATED")).toBe(false);
    expect(isTerminal("IMPLEMENTING")).toBe(false);
  });

  it("allows cancellation from most non-terminal states", () => {
    const cancellable: TaskStatus[] = [
      "CREATED",
      "ANALYZING",
      "BLUEPRINT_PENDING",
      "BLUEPRINT_APPROVED",
      "WORKSPACE_READY",
      "IMPLEMENTATION_PENDING",
      "IMPLEMENTING",
      "VERIFICATION_PENDING",
      "VERIFYING",
      "REVIEW_PENDING",
    ];
    for (const s of cancellable) {
      const r = transition(s, "CANCELLED" as TaskStatus);
      expect(r.ok).toBe(true);
    }
  });

  it("does not allow transitions out of terminal states", () => {
    for (const terminal of ["COMPLETED", "FAILED", "CANCELLED"] as const) {
      for (const target of validStates) {
        if (target === terminal) continue;
        const r = transition(terminal, target as TaskStatus);
        expect(r.ok).toBe(false);
      }
    }
  });
});
