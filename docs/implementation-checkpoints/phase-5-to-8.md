# Phase 5–8 Checkpoint — Model Guard, Agent Adapters, MCP, and Verification

- Date: 2026-12-13
- Status: IMPLEMENTED; production activation and real multi-session E2E are release gates
- Branch: `feat/persistent-task-orchestration`
- Worktree: `F:\Development\Worktrees\SpecWeft-persistent-task-orchestration`
- Base commit: `954d35385eaba53713c1151a80b4f830b041af83`

## Phase 5 — Model switch guard

- OpenCode V2 context hook compares the selected provider/model with the active task checkpoint.
- A change transitions the checkpoint to `switch-pending` while preserving the project lease and active Task ID.
- Mutating tools are removed from the replacement model context; the independent permission hook also denies writes.
- Resume requires the exact checkpoint SHA-256 through `specweft.queue.resume_ack`.
- Limitation: UI-level model switching in Codex/Claude or switching between separate CLI applications cannot be intercepted by the OpenCode plugin. Those transitions must use the MCP prepare/resume protocol and checkpoint reconstruction.

## Phase 6 — Agent adapters

- OpenCode, Codex CLI, and Claude Code adapters use argument arrays and supported non-interactive command forms.
- Native session/thread IDs are parsed from CLI output and persisted in the `agent_sessions.native_session_id` column.
- Resume argument construction is implemented for OpenCode `--session`, Codex `exec resume`, and Claude `--resume`.
- Capability flags intentionally remain false until real end-to-end continuation is validated; checkpoint-based deterministic reconstruction remains the safe fallback.
- Local help verification confirmed the required flags for OpenCode CLI v2.5.1, installed Codex CLI, and installed Claude Code.

## Phase 7 — MCP and OpenCode control

- MCP tools cover FIFO list/claim, heartbeat, release, checkpoint, prepare model switch, resume acknowledgement, lock status, recovery, requeue, and owner-authorized cancellation.
- Queue state and project leases are shared across stdio MCP processes using the file-backed cross-process store; no shared in-memory sql.js instance is assumed.
- The OpenCode local plugin intercepts task prompts, queues them durably, injects task/lease context, blocks unowned writes, and nudges paused FIFO work for automatic continuation.
- `@opencode/plugin@2.5.1` is scoped to this feature worktree under `.opencode/package.json`; no global OpenCode config or MyDesktopMcpServer configuration was changed.

## Phase 8 — Tests and security

- Full Vitest: 21 files, 178 tests passed.
- TypeScript project check: passed.
- Standalone OpenCode plugin type check against the pinned V2 SDK: passed.
- Plugin hook integration: 6 tests passed across FIFO admission, model-switch denial/acknowledgement, execution pause/requeue/resume nudge and MCP orchestration controls.
- Cross-process store tests cover concurrent claims, independent project locks, stale lease fail-closed behavior, fencing-token ownership, crash recovery, and checkpoint integrity.
- Codex and Claude native resume capabilities remain disabled pending live CLI session continuation tests.
- `git diff --check`: passed; only Windows line-ending warnings.
- `pnpm audit --prod`: no known vulnerabilities after upgrading Zod to `^4.6.7`; validator and UUID fixtures were updated for Zod 4 compatibility.
- OpenCode v2.5.1 local server startup from the feature worktree succeeded and was stopped cleanly. The global `opencode plugin list` returned no global plugins; it does not verify project-local plugin loading. No model request was issued, so live plugin activation and multi-session execution remain unverified.

## Security review

- Queue mutation and lease operations verify owner/session and fencing token.
- Expired leases are not stolen while owner-process liveness is true or ambiguous; recovery fails closed. Exact owner tokens may release/cancel an expired but not-yet-reclaimed lease; a stale token cannot affect a new owner.
- Checkpoints are SHA-256 integrity checked and contain model/provider identity only, never credentials.
- The plugin applies both context tool removal and permission-hook denial, so model instructions are not the only enforcement layer.
- Existing SpecWeft approval brokers remain the required path for host file/terminal operations.
- Residual risk: the OpenCode plugin's event-driven auto-resume and permission behavior still require a real two-session Desktop E2E. The server startup/discovery test is not equivalent to exercising live model execution.

## Final gates before activation

1. Run a disposable two-session test in OpenCode Desktop: task A active, task B queued, model switched, task A acknowledged/resumed/completed, then task B begins.
2. Repeat across two worktrees of the same project and across two independent projects.
3. Force-kill the owner process; verify recovery invalidates the old fencing token and resumes from checkpoint without replaying approvals or shell commands.
4. Validate actual Codex and Claude native session continuation before enabling their `supportsSessionResume` flags.
5. Review the final feature diff and preserve the original worktree status.

No main merge, push, PR, tag, release, global config activation, or MyDesktopMcpServer change was performed.
