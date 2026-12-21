---
name: made-in-zinjira-agent-adapters
description: "Provide narrow, version-aware adapters for OpenCode, optional Codex Planner and optional Claude diff-only Reviewer."
---

# Coding-agent CLI adapters

## Purpose
Provide narrow, version-aware adapters for OpenCode, optional Codex Planner and optional Claude diff-only Reviewer.

## Workflow
Detect executable/version read-only; verify documented CLI contract; pass argv arrays; minimize environment; capture output/exit; enforce timeout/cancel; normalize results.

## Security constraints
OpenCode implements. Codex is one-shot spec-only Planner. Claude is optional diff-only Reviewer. Never install/update/repair auth or shims without approval.

## Deliverables
Adapter interfaces, capability report and normalized execution result.

## Verification
Argument escaping, timeout, cancellation, missing binary, exit handling, parsing and redaction tests.

## Completion
Report inspected/changed files, exact tests and results, blockers, and residual risks. Distinguish design intent from implemented and verified behavior.
