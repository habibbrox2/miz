---
name: made-in-zinjira-task-orchestrator
description: "Manage task creation, classification, state transitions, scheduling, cancellation, recovery and result aggregation."
---

# Task lifecycle orchestration

## Purpose
Manage task creation, classification, state transitions, scheduling, cancellation, recovery and result aggregation.

## Workflow
Assign task/project/session IDs; classify risk; validate transitions; coordinate blueprint, workspace, approvals, execution, verification and reporting; persist state atomically.

## Security constraints
Reject invalid transitions. Never infer approval. Planner at most once per task; Reviewer optional; do not bypass security gates.

## Deliverables
State machine, transition events, recovery status and task summary.

## Verification
Transition, concurrency, restart/recovery, cancellation and duplicate-event tests.

## Completion
Report inspected/changed files, exact tests and results, blockers, and residual risks. Distinguish design intent from implemented and verified behavior.
