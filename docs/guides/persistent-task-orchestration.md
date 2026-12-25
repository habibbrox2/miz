# Persistent Task Orchestration — Operator Guide

## Current deployment boundary

This implementation exists only in the feature worktree:

`F:\Development\Worktrees\MIZ-persistent-task-orchestration`

The original `F:\Development\Tools\MIZ` working tree and global OpenCode configuration have not been changed. Do not copy the plugin into the original project or activate it globally until the live E2E gates in the phase-8 checkpoint pass.

## Prompt behavior

- A normal user prompt in this project is admitted to the persistent project FIFO.
- The first task is also queued; it does not bypass the execution lock.
- While a task owns the project lease, subsequent task prompts remain queued.
- The queue is ordered by a persistent monotonic sequence. Only the head task can claim the project lease.
- The plugin uses OpenCode execution events to checkpoint/pause unfinished work and nudge the same queued task for continuation.
- A task is not marked complete merely because an assistant turn ended. Completion requires the explicit verified release path.

## Explicit controls

| Control | Behavior |
|---|---|
| `/steer <message>` | Deliver a clarification to the active task. Only the current lease-owning session may use it. |
| `/queue <task>` | Explicitly enqueue a task, including when no task is currently active. |
| `/cancel-active` | Explicitly cancel the active task. The current session and fencing token are required. Aliases: `/miz-stop`, `/miz-stop`. |
| `/miz-resume <taskId>` | Resume a queued task from its checkpoint. Legacy alias: `/miz-resume`. |
| `miz.queue.list` | Inspect project FIFO entries and statuses. |
| `miz.queue.claim_next` | Claim the next FIFO task and project execution lease. |
| `miz.queue.heartbeat` | Renew the current valid lease. |
| `miz.queue.checkpoint` | Persist a hash-protected task checkpoint. |
| `miz.queue.prepare_model_switch` | Mark the current checkpoint switch-pending before changing models. |
| `miz.queue.resume_ack` | Acknowledge the exact checkpoint hash before write access is restored. |
| `miz.queue.release` | Release as completed only after verification, or pause/requeue unfinished work. |
| `miz.queue.cancel_active` | Explicitly cancel an active task using the exact owner session and lock token. |
| `miz.queue.recover` | Recover expired leases only when the owner process is confirmed absent. |

## Agent restriction for queue tools

Only the OpenCode `orchestrator` agent may call `miz.queue.*` tools (including the normalized `miz_queue_*` and `miz_miz_queue_*` tool names). The plugin permission hook denies queue-tool calls from `build` and all other agents, and fails closed when the agent is unknown.

## Model switching

- OpenCode provider/model changes are detected by the project-local context hook.
- On a detected change, write/terminal tools are removed and the permission hook independently denies mutations.
- The replacement model must inspect the checkpoint and current diff, then acknowledge the exact SHA-256 checkpoint through `miz.queue.resume_ack`.
- Codex and Claude Code CLI adapters can construct native resume arguments and persist native session IDs, but their `supportsSessionResume` capabilities remain disabled until real CLI continuation is tested. Use checkpoint reconstruction as the safe fallback.

## Recovery and fail-closed behavior

- The project lease is renewed while an OpenCode session is executing.
- On normal completion, failure or interruption, unfinished work is paused and returned to FIFO.
- After a host process exits, an expired lease can be recovered with a fresh fencing token.
- If the recorded owner PID is still alive or ambiguous (including possible PID reuse), automatic takeover is blocked. Inspect the owner and queue before manual recovery.
- A stale owner cannot checkpoint, renew, transition or release a lease after a new fencing token is issued.

## Validation boundary

The automated suite and plugin harness validate FIFO admission, cross-process locking, checkpoint integrity, model-switch denial/acknowledgement, and automatic pause/requeue/resume nudging. A real two-session OpenCode Desktop E2E, force-kill/restart test, and live Codex/Claude session continuation have not been run. No model request was issued during this implementation. Production activation remains gated on those checks.
