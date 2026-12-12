# Phase 4 — Persistent Checkpoints and Crash Recovery

- Status: COMPLETE

## Implementation
- Checkpoints persist the original request, completed/remaining steps, next action, changed files, Git state, tests, blockers and agent/model identity.
- Canonical checkpoint payloads are SHA-256 integrity protected.
- Interrupted work is paused and returned to FIFO only after safe owner release or confirmed owner-process absence.
- OpenCode execution events pause unfinished tasks and queue a resume nudge for the same task ID.
- On process restart, expired leases are recovered with a fresh fencing token; stale sessions must reacquire and acknowledge.

## Verification
- Checkpoint persistence, integrity, recovery, requeue and fencing tests passed.
- OpenCode plugin harness verifies pause/requeue/resume-nudge behavior.

## Security
- Checkpoints do not contain provider credentials or API keys.
- Hash mismatch and ambiguous owner liveness fail closed.
- Automatic recovery does not mark unfinished work complete.
