---
name: made-in-zinjira-packaging
description: "Prepare reproducible packaging and startup for supported Windows environment."
---

# Local Windows packaging

## Purpose
Prepare reproducible packaging and startup for supported Windows environment.

## Workflow
Inspect runtime; select minimal packaging; build reproducibly; include required files only; verify startup/upgrade/uninstall.

## Security constraints
No installer/global installation without approval. No credentials bundled. Background service needs separate approval.

## Deliverables
Packaging config, artifacts, startup guide, hashes and rollback instructions.

## Verification
Clean startup, missing dependencies, spaces in paths, integrity, upgrade and uninstall tests.

## Completion
Report inspected/changed files, exact tests and results, blockers, and residual risks. Distinguish design intent from implemented and verified behavior.
