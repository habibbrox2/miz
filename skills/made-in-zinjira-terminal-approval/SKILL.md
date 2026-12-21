---
name: made-in-zinjira-terminal-approval
description: "Require separate single-use approval for every terminal process invocation."
---

# Exact terminal command approval

## Purpose
Require separate single-use approval for every terminal process invocation.

## Workflow
Capture executable, exact argv, cwd, relevant environment, task/session, risk and side effects; display; validate binding; execute via broker; capture result; terminate on timeout/cancel.

## Security constraints
No blanket shell-session approval. Avoid shell concatenation. Any executable/argv/cwd/env change requires new approval.

## Deliverables
Command approval contract, risk record, broker result and audit event.

## Verification
Argument mutation, executable substitution, cwd mismatch, injection, env leakage, replay, expiry, timeout and child-process tests.

## Completion
Report inspected/changed files, exact tests and results, blockers, and residual risks. Distinguish design intent from implemented and verified behavior.
