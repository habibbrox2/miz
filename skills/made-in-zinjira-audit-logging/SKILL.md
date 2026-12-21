---
name: made-in-zinjira-audit-logging
description: "Record minimal metadata for tasks, approvals, policy decisions, agent sessions and verification."
---

# Privacy-preserving audit events

## Purpose
Record minimal metadata for tasks, approvals, policy decisions, agent sessions and verification.

## Workflow
Define event schema; correlate events; record actor/task/operation/decision/time/outcome; redact; bound retention; protect integrity where implemented.

## Security constraints
Never log tokens, passwords, keys, full prompts, source contents or secret environment values. Do not claim tamper-proof storage without integrity controls.

## Deliverables
Event schema, redaction rules, retention policy and audit trail.

## Verification
Secret leakage, tampering, log injection, correlation, rotation and storage ACL tests.

## Completion
Report inspected/changed files, exact tests and results, blockers, and residual risks. Distinguish design intent from implemented and verified behavior.
