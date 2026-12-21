# Persistent Task Orchestration — User Guide

## Default behavior

The SpecWeft OpenCode plugin admits every non-empty user prompt into a durable, project-scoped FIFO queue. The first task is queued too; it must acquire the project's execution lease before it can use mutating tools.

While task A owns the project lease, new task prompts become queued entries. They do not replace or steer task A. Tasks execute in queue sequence order, one writer per project. Different projects may run independently.

## User controls

### Queue a task

Normal task prompts are queued automatically. The explicit prefix is also supported:

```text
/queue Implement the next feature
```

### Clarify the active task

Use `/steer` only when the current session owns the active task:

```text
/steer Keep the existing API backward-compatible; do not change the public response shape.
```

The clarification is delivered to the active task and is not added as a new queue entry. A different session cannot steer another session's active task.

### Explicitly cancel the active task

```text
/cancel-active
```

The current owner session must issue this command. The task is marked cancelled; unfinished work is not marked completed. A replacement task may be supplied after the prefix:

```text
/cancel-active Stop the current approach and implement the approved alternative.
```

Cancellation is not the default behavior. New work should normally be queued instead.

## Model/provider changes

When OpenCode's context hook detects a different provider/model during an active task, SpecWeft persists a switch-pending checkpoint and keeps the project lease. Mutating tools are removed and the permission hook denies write/terminal operations until the replacement model:

1. Reads the checkpoint and current Git diff.
2. Confirms completed steps, remaining steps, changed files, tests, and the exact next action.
3. Calls `made-in-zinjira.queue.resume_ack` with the checkpoint's exact SHA-256 hash.

Do not manually delete or edit the orchestration state file to bypass this guard.

## Automatic resume

When an execution ends without an explicit verified completion, SpecWeft pauses and requeues the unfinished task. It nudges the same OpenCode session to resume the same task ID before later FIFO entries. The next model must reconcile the checkpoint with the current workspace before editing.

If the original session no longer exists or automatic resume cannot be delivered, the task remains in the durable queue for manual recovery. A lease whose owner process may still be alive is not stolen automatically.

## Scope and limitations

- Queue and lease scope is the OpenCode project ID, not an individual terminal tab.
- The plugin protects OpenCode V2 sessions. Model changes in separate Codex/Claude applications cannot be intercepted by the OpenCode plugin; use SpecWeft's MCP prepare-switch and resume-ack protocol.
- Native Codex/Claude/OpenCode CLI session-resume capability flags remain disabled until live CLI continuation E2E is validated. Checkpoint reconstruction is the safe fallback.
- Plugin discovery and unit/integration tests do not replace a real two-session Desktop E2E. Keep global activation disabled until that release gate passes.
- No automatic commit, push, merge, tag, or release is performed.
