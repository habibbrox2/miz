# SpecWeft User Guide

**SpecWeft — AI Development Blueprint & Orchestration System**  
**Plan. Build. Verify. Deliver.**

This guide walks through using SpecWeft to manage a development task end to end.

**Important:** This MVP does **not** enforce OS-level isolation. Agents run with your full user privileges. Do not run untrusted agent sessions with write or terminal access. See `docs/known-limitations.md`.

## The SpecWeft workflow

1. **Create a task** — describe what you want done, in which project.
2. **Analyze & classify** — SpecWeft classifies the task (small / medium / complex / critical).
3. **Generate a blueprint** — a structured implementation contract (when planning is warranted).
4. **Approve the blueprint** — review and approve before implementation.
5. **Create a workspace** — isolated scratch area for the agent.
6. **Implement** — OpenCode implements the approved scope.
7. **Verify** — run tests and static checks; capture evidence.
8. **Review (optional)** — Claude Reviewer on the diff, for medium+ tasks.
9. **Approve protected operations** — each file write and terminal command needs your explicit approval.
10. **Complete** — produce a final report.

## Creating a task

Through the MCP surface (OpenCode Desktop):

```
specweft.create_task({
  "projectId": "my-project",
  "title": "Add user export feature",
  "description": "Implement CSV export for the users table",
  "classification": "medium",
  "priority": "normal"
})
```

This returns a `taskId`. Use it in all subsequent calls.

## Checking task status

```
specweft.get_task({ "taskId": "<taskId>" })
```

Returns the task's current status (`CREATED`, `ANALYZING`, `BLUEPRINT_PENDING`, `BLUEPRINT_APPROVED`, `WORKSPACE_READY`, `IMPLEMENTING`, `VERIFYING`, `COMPLETED`, `FAILED`, `CANCELLED`).

## Listing tasks

```
specweft.list_tasks({ "status": "CREATED" })
```

Optionally filter by `status` and/or `projectId`.

## Approvals

Every protected operation (file write, terminal command) requires your explicit approval.

### Listing pending approvals

```
specweft.list_approvals({ "taskId": "<taskId>" })
```

Returns approvals awaiting your decision.

### Approving or denying

```
specweft.decide_approval({
  "approvalId": "<approvalId>",
  "decision": "approved",   // or "denied"
  "decidedBy": "your-name"
})
```

- **Approved** — the operation may proceed (single-use, bound to exact claims).
- **Denied** — the operation is cancelled; no further action.

Once consumed, an approval cannot be reused. Any change to the operation (path, args, content) requires a new approval.

## Isolation probe

Before allowing an agent to write or run commands, check what OS-level isolation is available:

```
specweft.probe_isolation({})
```

This is read-only and changes nothing. It reports whether restricted tokens, NTFS ACLs, Job Objects, etc. are usable on your host.

## Verification

Run automated checks through the verification engine (invoked internally during implementation). Results include exit code, stdout/stderr, and a sanitized evidence summary. A check passes **only** if it ran and returned exit code 0.

## Cancellation

```
specweft.cancel_task({ "taskId": "<taskId>", "reason": "user cancelled" })
```

Valid from most non-terminal states. Terminal states (`COMPLETED`, `FAILED`, `CANCELLED`) cannot be cancelled.

## Final report

When a task reaches `COMPLETED`, produce a final report containing: task summary, blueprint reference, agent execution summary, modified files, approval history, test results, security findings, known limitations, and final status.

## Safety rules

- **Never** share your approval decision without reviewing the exact command or file path.
- **Never** reuse an approval for a different operation.
- **Never** run untrusted agents with write access until OS isolation is implemented.
- **Keep secrets out** of task descriptions, blueprints, and approval purposes.
