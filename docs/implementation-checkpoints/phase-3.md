# Phase 3 — FIFO Scheduler and Project Execution Lock

- Status: COMPLETE

## Implementation
- Atomic `claimNext` obtains the earliest queued task for a project.
- One project-scoped execution lease prevents parallel task execution in that project.
- Lease ownership binds project, task, session, PID and a random fencing token.
- Heartbeats extend only a currently valid lease.
- All protected checkpoint, transition, release and cancellation operations validate the current owner and fencing token.
- Explicit active cancellation requires the exact current fencing token.

## Verification
- Concurrent multi-process claim tests passed.
- Independent project locks tested.
- Stale/expired owner recovery and token mismatch tests passed.

## Security
- Expired lease takeover requires the recorded owner process to be absent.
- A live or ambiguous PID blocks recovery; PID reuse can cause a safe stall, not concurrent ownership.
- The original task's token cannot mutate state after a new claim.
