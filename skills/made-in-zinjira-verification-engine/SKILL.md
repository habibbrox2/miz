---
name: made-in-zinjira-verification-engine
description: "Run approved tests, type checks, lint, builds, dependency checks and artifact validation."
---

# Quality-gate orchestration

## Purpose
Run approved tests, type checks, lint, builds, dependency checks and artifact validation.

## Workflow
Resolve verification profile; obtain command approval; execute exact commands; capture exit/output; classify failures; aggregate evidence; block false success.

## Security constraints
Skipped/mocked checks are not passes. Side-effecting commands need approval. Never suppress failures.

## Deliverables
Verification plan, run records, evidence index and report.

## Verification
Exit code, timeout, output truncation, missing tool, flaky test and false-positive tests.

## Completion
Report inspected/changed files, exact tests and results, blockers, and residual risks. Distinguish design intent from implemented and verified behavior.
