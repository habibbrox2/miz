---
name: made-in-zinjira-e2e-testing
description: "Exercise real lifecycle from task and blueprint through approvals, execution, verification and report."
---

# End-to-end workflow tests

## Purpose
Exercise real lifecycle from task and blueprint through approvals, execution, verification and report.

## Workflow
Use disposable project; create task; validate blueprint; trigger pending operations; approve/deny; verify broker; test cancellation/recovery; inspect report and audit.

## Security constraints
Never use production credentials or real user project data. Distinguish simulated tests from real OS enforcement.

## Deliverables
E2E scenarios, evidence bundle and pass/fail report.

## Verification
Happy path, denial, timeout, replay, disconnect, crash, recovery, concurrency and bypass tests.

## Completion
Report inspected/changed files, exact tests and results, blockers, and residual risks. Distinguish design intent from implemented and verified behavior.
