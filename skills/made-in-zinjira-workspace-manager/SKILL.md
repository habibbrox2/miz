---
name: made-in-zinjira-workspace-manager
description: "Create task-scoped storage for blueprint, state, artifacts, approvals, verification, review and logs."
---

# Per-task workspace management

## Purpose
Create task-scoped storage for blueprint, state, artifacts, approvals, verification, review and logs.

## Workflow
Create under approved root; apply restrictive ACLs; write metadata atomically; bind task/workspace; track artifacts; recover interrupted operations; cleanup only after approval.

## Security constraints
Prevent cross-task access/path escape. Workspace separation alone is not OS process isolation. Never clean user data without approval.

## Deliverables
Workspace layout, manifest, artifact registry and recovery report.

## Verification
Traversal, junction/symlink, ACL, cross-task, race, crash recovery and cleanup tests.

## Completion
Report inspected/changed files, exact tests and results, blockers, and residual risks. Distinguish design intent from implemented and verified behavior.
