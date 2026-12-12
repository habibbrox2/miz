# ADR-001: Persistent Task Orchestration and Cross-Process Coordination

- Status: Accepted for implementation
- Date: 2026-12-12
- Scope: SpecWeft only
- Implementation branch: `feat/persistent-task-orchestration`

## Context

OpenCode starts multiple stdio MCP server processes. Each process currently constructs an in-memory `SqlPersistence`, so task state is isolated per process and disappears when that process exits. A process-local mutex cannot serialize claims across MCP processes. Pointing independent `sql.js` instances at one SQLite file is unsafe because sql.js does not provide a shared cross-process connection/transaction manager.

The implementation must preserve existing work, avoid a new native dependency, and fail closed when ownership cannot be established.

## Decision

Use a dedicated, user-profile-scoped, file-backed orchestration state store with a cross-process exclusive lock file. The store is separate from the existing SQL metadata database and contains only orchestration metadata (queue entries, execution leases, checkpoints, model-switch state, audit metadata).

- Windows default state root: `%LOCALAPPDATA%\SpecWeft\state`.
- Other platforms: `$XDG_STATE_HOME/specweft`, falling back to `~/.local/state/specweft`.
- All reads and writes acquire the same exclusive lock, reload the latest state from disk, validate its schema, and release the lock after the operation.
- Writers create the lock with exclusive-create semantics (`open(..., 'wx')`), write a random owner token and process metadata, and fail closed on malformed or ambiguous locks.
- State updates use write-to-temp plus atomic rename. A failed parse, failed hash check, or ambiguous lock is an error; the store never silently resets corrupt state.
- Queue order is a monotonically increasing sequence number. FIFO is the default; priority is not allowed to reorder normal queue entries.
- A project may have at most one active execution lease. The lease records task, project, owner session, process ID, random fencing token, heartbeat and expiry.
- A project execution lease is reclaimed only after its heartbeat expires AND the recorded owner process is confirmed absent. A live or ambiguous PID blocks takeover; PID reuse can therefore cause a conservative stall, never an unsafe second writer. OpenCode session execution completion/failure/interruption events release the exact current owner token and pause unfinished work. Every new claim receives a fresh random fencing token; stale sessions cannot renew, checkpoint, transition, or release a reclaimed lease. A worker that loses ownership must reacquire and acknowledge the checkpoint before editing again.
- The much shorter database/state-file transaction lock uses exclusive file creation. A stale transaction lock is reclaimed only after its recorded process is confirmed absent. If the PID appears alive (including a possible PID reuse) or metadata is malformed, the transaction lock fails closed rather than allowing a second writer.
- Checkpoints are versioned JSON records with SHA-256 integrity hashes, timestamps, task/spec identity, completed and remaining steps, next action, changed paths, Git metadata, tests, blockers, and agent/session/model identifiers. Credentials and prompt secrets are prohibited.
- Model switching is a two-step protocol: prepare-switch writes a checkpoint and marks the task switch-pending while retaining the project lease; the replacement worker must acknowledge the same task/checkpoint and prove lease ownership before continuing.
- Recovery never replays approvals, shell commands, or destructive actions. It restores task context and requires a new explicit action from the agent/user.

## Security boundaries and limitations

This is an application-level coordination boundary for work routed through SpecWeft. It cannot stop an agent from using native editor/shell/file tools that bypass SpecWeft. OpenCode's global MCP configuration will not be changed in this implementation; a separate migration snippet will be documented.

The state directory relies on the current user's OS profile ACL. On POSIX, restrictive file permissions are applied. On Windows, the implementation must verify/document the inherited user-profile ACL and must not claim an OS sandbox. Same-user malicious processes remain outside this application's threat boundary.

A process that is still alive after lease expiry blocks automatic takeover. This favors safety over availability and avoids unsafe PID-reuse assumptions.

## Consequences

- All MCP instances share one persistent queue and lease store without sharing live sql.js database instances.
- Queue claims and lease mutations are serialized across processes.
- Short synchronous file-lock waits can briefly block MCP tool calls; contention has a bounded timeout and returns a clear error.
- Corrupt state and ambiguous stale locks require operator recovery rather than silent data loss.
- The existing SQL task store remains the source for current Task CRUD; orchestration state is a durable coordination index and must be reconciled against task records.

## Verification plan

FIFO sequence tests, concurrent claim tests using independent store instances and child processes, lease ownership/heartbeat/expiry tests, stale PID fail-closed tests, checkpoint integrity/tamper tests, model-switch acknowledgement tests, crash recovery tests, complete Vitest suite, TypeScript no-emit/build, and original-working-tree preservation checks.
