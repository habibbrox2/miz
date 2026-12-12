You are implementing SpecWeft Persistent Task Orchestration on ALIF-HOME.

USER AUTHORIZATION:
- Implementation is approved.
- Work ONLY in: F:\Development\Worktrees\SpecWeft-persistent-task-orchestration
- Branch: feat/persistent-task-orchestration
- Original repo F:\Development\Tools\SpecWeft MUST remain untouched.
- No main merge, no push, no PR, no tag, no release, no release workflow.
- Do not alter global OpenCode configuration, credentials, model/provider settings, or MyDesktopMcpServer. Preserve them.
- Existing pre-existing changes from the verified backup are intentionally present in this worktree. Preserve them; do not reset, revert, clean, overwrite, or commit them as a bulk change.
- Do not install paid tools or add runtime dependencies unless absolutely required and justified. Prefer existing sql.js, Node built-ins, SQLite-compatible FOSS.
- Never print secrets, tokens, API keys, credential files, or sensitive environment values.
- No destructive commands, no history rewriting.

STARTING STATE:
- Verified backup: F:\Development\Backups\SpecWeft-Orchestration-Preflight-20261212-231327
- Worktree was created from HEAD 954d35385eaba53713c1151a80b4f830b041af83 and then the verified snapshot overlaid.
- It contains the pre-existing 26 modified tracked files and 11 untracked files; confirm actual git diff + untracked paths rather than relying on status stat-cache noise.
- node_modules is a junction to F:\Development\Tools\SpecWeft\node_modules. Do not remove or replace it.
- Baseline from original working tree: 143 Vitest tests passed and tsc --noEmit passed.
- Current SpecWeft MCP is launched as 14 stdio processes under OpenCode service; each currently creates a new SqlPersistence() with in-memory DB. This must be fixed safely.

REQUIRED IMPLEMENTATION:
Implement the 8 approved phases, sequentially, with a checkpoint and tests after EACH phase:

Phase 1 — Worktree isolation / design:
- Verify current branch and original repo status unchanged.
- Write an architecture decision record describing single-writer coordination across multiple stdio MCP server processes, data lifecycle, failure modes, lock ownership, security boundaries, model-switch protocol.
- Record baseline and preserve inherited changes. Do not commit inherited work.
- Save checkpoint report.

Phase 2 — Persistent task queue:
- Queue all new implementation tasks, FIFO by monotonic sequence (not timestamps alone).
- Persist queue state on disk; no in-memory-only default for production composition root/MCP server.
- Keep existing Task CRUD APIs compatible where possible.
- New tasks must default to QUEUED/awaiting execution and cannot begin implementation until claimed by scheduler.
- Preserve explicit priority only as documented override; default strict FIFO.

Phase 3 — Scheduler / project execution lock:
- Enforce one active implementation writer per project across ALL MCP server processes.
- Use robust cross-process single-writer coordination. sql.js is in-memory and does not provide safe multi-process file locking by itself. Do NOT simply point 14 independent sql.js instances at one DB file.
- Select a safe design: e.g. a single local coordinator service with authenticated IPC/named pipe, or atomic lock + reload/transaction design proven safe on Windows. Document threat model and stale lock recovery.
- Locks must be lease-based with owner process/session, task ID, project ID, heartbeat/expiry, safe stale-owner detection, and explicit release. Avoid PID-reuse errors.
- FIFO claims must be atomic. Concurrent clients cannot claim same task.
- A task can only be marked implementation-ready after acquiring project lock.
- If no reliable cross-process lock can be proven, fail closed and document blocker; never claim enforcement when only process-local locks exist.

Phase 4 — Persistent checkpoint / recovery:
- Checkpoint stores Task ID, user request/description, accepted spec/blueprint hash, completed steps, remaining steps, exact next action, changed file paths, git branch/HEAD, test results, known blockers, agent kind/session ID, model/provider identity where available (never credentials).
- Atomic writes, schema version, integrity hash, timestamps.
- Recovery after crash/restart must preserve unfinished work and put it into resumable/paused state; never silently mark it COMPLETED or discard it.
- Recovery must NOT replay consumed approvals, destructive commands, or arbitrary prior shell commands.
- Checkpoint after meaningful milestones and before process/session termination or model switch.

Phase 5 — Model switch guard:
- Define an explicit prepare-switch / resume protocol. Persist checkpoint before switch; new model must load and acknowledge checkpoint before editing.
- Add hooks/adapters only where actual documented CLI capabilities exist; inspect local CLI help/version for OpenCode, Codex, Claude. Do not invent flags or claim intercepting model selection UI if impossible.
- Keep active Task ID and project lock across model switch; no second task starts.
- If UI-level switch cannot be intercepted, implement fail-safe protocol and clearly document limitation.

Phase 6 — Agent adapters:
- Integrate OpenCode/Codex/Claude adapters with task resume metadata and capability detection.
- Resume same task where CLI provides supported session resume. If not, reconstruct from checkpoint with a deterministic resume brief.
- Preserve Planner once-per-task, optional diff-only Reviewer, approval requirements, no direct unapproved host writes.
- Do not falsely mark supportsSessionResume true without tested support.

Phase 7 — MCP/control center:
- Expose safe MCP tools for enqueue, list queue, claim/active task, checkpoint, pause/resume, prepare model switch, complete/release, lock status, recovery report.
- Every write path must verify ownership/lock and task state.
- Keep existing MCP tools backward-compatible.
- Do not change global OpenCode config; create a documented integration snippet and migration procedure only. Do not change MyDesktopMcpServer.

Phase 8 — tests / security / docs:
- Unit tests: FIFO ordering, concurrent claims, one lock per project, lease renew/expiry, PID reuse protection, crash recovery, atomic checkpoint integrity, switch guard, resume behavior, cross-process contention.
- Run all existing + new tests and tsc/build. Add Windows integration tests where feasible.
- Security review: path handling, local IPC auth, ACL assumptions, no secrets in checkpoints/logs, fail-closed behavior, denial of unowned actions.
- Update docs in English and Bengali, limitations, setup/rollback, and phase checkpoint records.
- Report exact tests and actual outcomes. Do not claim pass without inspected output.

EXECUTION PROTOCOL:
1. Read AGENTS.md, relevant skills, current source/tests/docs. Respect repository instructions.
2. Follow orchestrator role: architect read-only review first; developer implementation; reviewer read-only diff review; tester executes tests. If subagents are unavailable, state and proceed carefully.
3. Run one phase at a time. At end of each phase:
   - run relevant tests and TypeScript check if code changed;
   - security review of that phase's diff;
   - create a checkpoint report under docs/implementation-checkpoints/ and a copy/patch under F:\Development\Backups\SpecWeft-Orchestration-Checkpoints\ (create timestamped subfolder);
   - verify original repo git status is unchanged;
   - then proceed.
4. Keep changes focused; do not reformat unrelated files. Use existing conventions and types.
5. Do not stage or commit inherited pre-existing changes. Local implementation commits are not required; checkpoints may be file/patch snapshots.
6. If a phase cannot be implemented safely, stop that phase, record blocker and exact evidence; do not fake completion.
7. At finish, show branch/worktree path, actual changed files, tests, security findings, limitations, and explicitly confirm no main merge/push/release.

Begin now.