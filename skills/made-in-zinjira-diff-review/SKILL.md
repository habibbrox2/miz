---
name: made-in-zinjira-diff-review
description: "Review only task Git diff and directly relevant evidence."
---

# Bounded optional diff review

## Purpose
Review only task Git diff and directly relevant evidence.

## Workflow
Collect scoped diff; pass minimal context; inspect correctness/security/regressions/tests; report severity and remediation without edits.

## Security constraints
Optional. No full-repository scan by default. Reviewer must not edit files.

## Deliverables
Diff review report and limitations.

## Verification
Scope restriction, no-write guarantee and finding traceability.

## Completion
Report inspected/changed files, exact tests and results, blockers, and residual risks. Distinguish design intent from implemented and verified behavior.
