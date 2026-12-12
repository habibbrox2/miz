# Phase 2–4 Checkpoint — Persistent Queue, Agent Resume, and OpenCode Admission

- Date: 2026-12-13
- Status: IMPLEMENTED; real model-execution E2E remains pending
- Branch: `feat/persistent-task-orchestration`
- Worktree: `F:\Development\Worktrees\SpecWeft-persistent-task-orchestration`
- Base commit: `954d35385eaba53713c1151a80b4f830b041af83`

## Implemented

- Cross-process file lock and atomic JSON state replacement for persistent queue state.
- Monotonic FIFO sequence, project-scoped execution leases, fencing tokens, lease heartbeat, stale lease recovery.
- SHA-256 integrity-protected checkpoints and model-switch pending/acknowledgement workflow.
- OpenCode, Codex CLI, and Claude Code CLI adapters capture native session/thread IDs and construct native resume arguments.
- Adapter `supportsSessionResume` remains false until each CLI's actual resume behavior is exercised end-to-end; checkpoint-based reconstruction remains the declared fallback.
- Native session IDs are persisted in the agent-session SQL record, with a backward-compatible schema migration.
- OpenCode V2 local plugin admission hook: every user task prompt is durably enqueued; the first prompt is also queued rather than bypassing the project lock.
- Write/terminal tools are removed unless the current session owns a valid project lease.
- Permission evaluation independently denies mutating actions for unowned sessions or unacknowledged model-switch checkpoints.
- Model/provider changes detected in the OpenCode context hook create a switch-pending checkpoint; writes stay blocked until the replacement model acknowledges the exact SHA-256 checkpoint.
- Execution events pause and requeue unfinished work; automatic resume nudges the same task ID in FIFO order. Duplicate nudges are suppressed while the session is running.
- OpenCode plugin SDK dependency is isolated under `.opencode/package.json`; global OpenCode configuration was not changed.

## Verification

- Project TypeScript check: passed.
- OpenCode plugin standalone TypeScript check against `@opencode/plugin@2.5.1`: passed.
- Targeted Vitest before plugin integration: 59 tests passed.
- Plugin hook integration tests: 6 passed across the project plugin and MCP plugin harnesses.
- Full Vitest suite: 21 files, 178 tests passed.
- OpenCode CLI version: `v2.5.1`; `opencode run --help` confirmed `--session` and `--format json`.
- `opencode plugin list` returned no globally installed plugins; this command lists global package plugins and is not a project-plugin discovery test. The project-local plugin source and scoped SDK package are present, but live plugin activation remains an E2E gate.
- A local OpenCode V2 server started successfully from the feature worktree and was then stopped. No model request was sent.
- `git diff --check`: exit code 0; Windows line-ending warnings only.

## Security and preservation

- The original repository remains on `feat/mvp-hardening`; its current 35 status entries exactly match the verified preflight backup snapshot (26 tracked modifications and 9 untracked entries). No original source files were edited by implementation commands.
- The feature-worktree `node_modules` junction was temporarily detached during an isolated dependency verification step, then restored to the exact original target. The target directory under the original project was not modified. The OpenCode SDK dependency is scoped to the feature worktree's `.opencode/node_modules`. This was an operational deviation from the preflight guard and is disclosed here.
- No global OpenCode configuration activation or restart was performed.
- No MyDesktopMcpServer changes.
- No main merge, push, tag, PR, or release.

## Remaining

- Run a real two-session OpenCode Desktop E2E with two concurrent sessions and two projects; verify FIFO admission, lease enforcement, model switch, crash/restart recovery, and no duplicate execution.
- Validate Codex and Claude native resume against installed CLI versions before enabling their capability flags.
- Review the full diff for any unowned mutation path not covered by the plugin's permission hook and SpecWeft approval brokers.
- No real model execution was performed; production activation remains blocked until the live E2E gates pass.
