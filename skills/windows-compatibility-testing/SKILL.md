---
name: windows-compatibility-testing
description: "Validate runtime, filesystem, process, path, permission and startup behavior on Windows."
---

# Windows compatibility validation

## Purpose
Validate runtime, filesystem, process, path, permission and startup behavior on Windows.

## Workflow
Record build/edition/runtime; test clean startup; paths with spaces/non-ASCII; ACL/process APIs; document unsupported environments.

## Security constraints
Read-only inspection first. Do not enable Windows features or change system settings without approval.

## Deliverables
Compatibility matrix and reproducible environment report.

## Verification
Path variants, ACLs, long paths, process tree, ports and startup/shutdown tests.

## Completion
Report inspected/changed files, exact tests and results, blockers, and residual risks. Distinguish design intent from implemented and verified behavior.
