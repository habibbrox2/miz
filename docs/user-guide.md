# SpecWeft User Guide

**SpecWeft — AI Development Blueprint & Orchestration System**  
**Plan. Build. Verify. Deliver.**

This guide walks through using SpecWeft to manage a development task end to end.

**Important:** SpecWeft uses host-native execution, not a separate sandbox. Agents and commands run with your current user permissions. Approval applies only to operations routed through SpecWeft; native agent tools may bypass it. Use only trusted agents, repositories, skills, and MCP servers. See `docs/architecture/host-native-execution.md`.

## The SpecWeft workflow

1. **Create a task** — describe what you want done, in which project.
2. **Analyze & classify** — SpecWeft classifies the task (small / medium / complex / critical).
3. **Generate a blueprint** — a structured implementation contract (when planning is warranted).
4. **Approve the blueprint** — review and approve before implementation.
5. **Create a workspace** — an organized scratch area for task files and evidence (not an OS-enforced isolation boundary).
6. **Implement** — OpenCode implements the approved scope.
7. **Verify** — run tests and static checks; capture evidence.
8. **Review (optional)** — Claude Reviewer on the diff, for medium+ tasks.
9. **Approve protected operations** — file writes, terminal commands, and Git writes routed through SpecWeft require approval; native agent tools may bypass these workflows.
10. **Complete** — produce a final report.

## Using SpecWeft through OpenCode Desktop (MCP)

SpecWeft exposes an MCP server so you can manage workflows through OpenCode Desktop. Configure it as a local stdio server (see `docs/installation.md`).

### Available MCP tools

| Tool | Description | Approval required |
|---|---|---|
| `specweft.create_task` | Create a new task in a project | No |
| `specweft.get_task` | Get task status | No |
| `specweft.list_tasks` | List tasks (filter by status/project) | No |
| `specweft.cancel_task` | Cancel a running/pending task | No |
| `specweft.list_approvals` | List pending approvals | No |
| `specweft.decide_approval` | Approve or deny a pending approval | No (decision itself) |
| `specweft.probe_isolation` | Read-only Windows isolation capability probe | No |
| `specweft.git.status` | Working tree status (read-only) | No |
| `specweft.git.diff` | Working tree diff (read-only) | No |
| `specweft.git.log` | Commit log (read-only) | No |
| `specweft.git.branch` | List branches (read-only) | No |
| `specweft.git.request_commit` | Request commit approval | Yes |
| `specweft.git.request_push` | Request push approval | Yes |
| `specweft.git.request_merge` | Request merge approval | Yes |
| `specweft.git.execute` | Execute an approved git operation | Yes (consumes nonce) |

## Creating a task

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

Returns the task's current status (`CREATED`, `ANALYZING`, `BLUEPRINT_PENDING`, `BLUEPRINT_APPROVED`, `WORKSPACE_READY`, `IMPLEMENTING`, `VERIFYING`, `REVIEW_PENDING`, `COMPLETED`, `FAILED`, `CANCELLED`).

## Listing tasks

```
specweft.list_tasks({ "status": "CREATED" })
```

Optionally filter by `status` and/or `projectId`.

## Agent adapters

SpecWeft includes adapters for three agents. Use the appropriate one for your task:

| Adapter | Role | CLI | Limit |
|---|---|---|---|
| OpenCode | Primary implementer | `opencode` | Required for all tasks |
| Codex | Optional one-shot Planner | `codex` | Max 1 call per task, spec only |
| Claude Code | Optional Reviewer | `claude` | Diff-only, optional |

The adapter contract uses argument arrays only (never shell concatenation), captures exit code / bounded stdout/stderr / duration, and enforces timeout + cancellation.

## Approvals — MCP and dashboard

Every protected operation (file write, terminal command, Git write) requires your explicit approval. There are two ways to decide:

### MCP decision (OpenCode Desktop)

```
specweft.list_approvals({ "taskId": "<taskId>" })
specweft.decide_approval({
  "approvalId": "<approvalId>",
  "decision": "approved",   // or "denied"
  "decidedBy": "your-name"
})
```

### Loopback approval dashboard

Start the dashboard server:

```powershell
node dist/src/dashboard/server.js
```

Then open `http://127.0.0.1:<port>` in your browser (the port is printed on startup). Sign in, review pending approvals with exact paths/commands, and approve or deny. The dashboard shows:

- Exact operation, target path, and risk summary before approval
- Distinct Write Approval and Terminal Approval views
- Dark mode with SpecWeft brand colors (Deep Navy, Electric Cyan, Electric Blue, Violet)
- Session expiry (30 minutes), revocation, and CSRF protection
- Metadata-only audit log (no secrets or file contents)

- **Approved** — the operation may proceed (single-use, bound to exact claims).
- **Denied** — the operation is cancelled; no further action.

Once consumed, an approval cannot be reused. Any change to the operation (path, args, content) requires a new approval.

## Isolation probe

Check the active execution mode and optional host capabilities:

```
specweft.probe_isolation({})
```

This is read-only and changes nothing. It reports that host-native mode is active; other OS capability checks are informational only. It does not start a sandbox or restrict agent permissions. Commands inherit your current user permissions.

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
- **Only run trusted agents, repositories, skills, and MCP servers** with write or terminal access in host-native mode; processes inherit your current user permissions and native tools may bypass SpecWeft approvals.
- **Keep secrets out** of task descriptions, blueprints, and approval purposes.
