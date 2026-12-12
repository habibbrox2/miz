# Phase 7 — MCP and OpenCode Integration

- Status: IMPLEMENTED; live multi-session activation remains pending

## Implementation
- MCP exposes queue list/claim, heartbeat, release, checkpoint, model-switch preparation, resume acknowledgement, lock status, recovery, requeue and owner-authorized active cancellation.
- Shared file-backed state is used across independent MCP stdio processes.
- The project-local OpenCode plugin is located under `.opencode/plugins`.
- Every new user task prompt enters the durable FIFO; `/steer` explicitly targets the active task and `/cancel-active` explicitly cancels it.
- Context and permission hooks enforce the project lease.
- Execution events pause unfinished work and nudge the same FIFO task for automatic continuation.
- Plugin SDK dependency is pinned to `@opencode/plugin@2.5.1` under the feature worktree's `.opencode/package.json`.

## Verification
- Three OpenCode plugin harness tests passed: FIFO admission, model-switch protection and automatic pause/requeue/resume nudge.
- Plugin source type-check passed against the actual OpenCode 2.5.1 SDK declarations.
- Local V2 server startup succeeded from the feature worktree; no model request was issued.

## Scope
- No global OpenCode config changes.
- No MyDesktopMcpServer changes.
