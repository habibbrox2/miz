---
name: made-in-zinjira-security-testing
description: "Turn threat scenarios into executable security tests and evidence."
---

# Threat-driven adversarial tests

## Purpose
Turn threat scenarios into executable security tests and evidence.

## Workflow
Map threat/control; define preconditions and expected denial; implement safe tests; capture evidence; classify severity; retest fixes.

## Security constraints
No destructive/host-wide tests without approval. Mocks do not prove OS isolation. Keep risky tests contained.

## Deliverables
Threat-test matrix, results, evidence and residual risks.

## Verification
Traversal, replay, unauthorized writes, approval mismatch, process escape, env leakage, CSRF, race and fail-closed tests.

## Completion
Report inspected/changed files, exact tests and results, blockers, and residual risks. Distinguish design intent from implemented and verified behavior.
