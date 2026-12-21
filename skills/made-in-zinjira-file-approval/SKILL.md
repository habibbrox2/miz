---
name: made-in-zinjira-file-approval
description: "Require explicit approval for file create/write/edit/replace/move; deletion disabled by default."
---

# File operation approval broker

## Purpose
Require explicit approval for file create/write/edit/replace/move; deletion disabled by default.

## Workflow
Bind task/project/session, operation, canonical path, content hash and expiry; show exact diff; receive user decision; revalidate immediately before trusted promotion; audit outcome.

## Security constraints
No blanket approval. Agent cannot self-approve. Denial, timeout, disconnect, mismatch or policy change cancels operation.

## Deliverables
Approval contract, promotion workflow and audit event.

## Verification
Unauthorized write, traversal, reparse escape, hash mismatch, replay, expiry, nonce, TOCTOU, deny and timeout tests.

## Completion
Report inspected/changed files, exact tests and results, blockers, and residual risks. Distinguish design intent from implemented and verified behavior.
