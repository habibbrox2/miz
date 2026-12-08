---
name: secure-process-supervision
description: "Control agent/command process lifetime, resource use, cancellation, child processes and output."
---

# Process-tree supervision

## Purpose
Control agent/command process lifetime, resource use, cancellation, child processes and output.

## Workflow
Spawn explicit executable+argv; minimize inherited handles/env; apply containment when supported; enforce limits; capture bounded output; terminate process tree on cancellation/failure.

## Security constraints
Do not kill only parent PID. Report containment limits. Do not expose secrets in command lines/logs.

## Deliverables
Lifecycle API, process-tree status and timeout/cancel/resource report.

## Verification
Orphan child, crash, timeout, cancellation race, handle inheritance, resource exhaustion and output flooding tests.

## Completion
Report inspected/changed files, exact tests and results, blockers, and residual risks. Distinguish design intent from implemented and verified behavior.
