# SpecWeft Roadmap

## Phase 0 — Environment Audit
**Status:** Performed on ALIF-HOME; BIOS virtualization setting confirmation remains pending.

- Inventory Windows, Node.js, npm, Git, OpenCode, Codex, Claude Code.
- Identify version drift and command-resolution issues.
- Record security gaps and unknowns.
- No installation or source modifications during the audit.
- Confirm BIOS virtualization settings without changing them.

## Phase 1 — Shared Instruction Framework
**Status:** Initial documentation created; smoke tests remain.

- Canonical AGENTS.md and Claude entry point.
- Agent role and usage-limit policy.
- Official version compatibility record.
- Validate agent instruction loading.
- Resolve Codex shim and CLI upgrades only after separate approval.

## Phase 2 — Blueprint Engine
- Task classification and project validation contracts.
- Blueprint schema and renderer.
- Evidence indexing and acceptance criteria.
- One-shot Planner adapter contract.
- Persist task artifacts and immutable blueprint revisions.

## Phase 3 — Agent Integration
- OpenCode implementation adapter.
- Codex one-shot planning adapter.
- Claude diff-only review adapter.
- Version detection, capability checks, timeout, cancellation, and quota-state handling.
- OpenCode Desktop integration contract.

## Phase 4 — Security and Approval Engine
**Status:** Architecture and test specifications documented; implementation not started.

- Admin dashboard and session security.
- Separate file-write and terminal approval brokers.
- Per-task workspace and trusted promotion workflow.
- Exact operation binding, content hash, expected target state, and single-use approvals.
- Project allowlists and sensitive exclusions.
- Windows execution-boundary capability and ACL feasibility probe.
- Dedicated restricted identity and NTFS ACL prototype in a disposable test environment.
- Child-process containment and network-deny/allowlist validation.
- Run negative security tests before enabling agent writes or terminal access.

## Phase 5 — Execution and Verification
- Task workspace and state machine.
- Git worktree lifecycle.
- Local test/build/static-analysis runner.
- Diff capture and optional reviewer.
- Final evidence report.

## Phase 6 — Production Validation
- End-to-end tests for allow/deny/timeout/replay/disconnect.
- Symlink, junction, reparse-point, hard-link, and path traversal tests.
- Process-tree cancellation tests.
- Network-egress denial tests.
- Broker atomic-promotion and TOCTOU tests.
- Agent quota and missing-executable tests.
- Backup, recovery, and upgrade strategy.
- User acceptance before enabling broader project scope.
- Security audit, metadata-only logging, recovery validation, artifact integrity, and release checklist.

## Phase gates
Each phase ends with changed-file summary, tests/evidence, security findings, known limitations, Git checkpoint recommendation, and an explicit approval gate. Do not automatically start the next phase.
