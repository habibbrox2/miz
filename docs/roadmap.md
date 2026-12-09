# SpecWeft Roadmap

## Phase 0 — Environment Audit
**Status:** Complete — performed on ALIF-HOME (see docs/baseline-report-2026-12-09.md).

- Inventoried Windows, Node.js, npm, Git, OpenCode, Codex, Claude Code.
- Identified version drift and command-resolution issues (Codex shim repaired; shim now resolves to codex-cli 0.174.0).
- Recorded security gaps and unknowns.
- BIOS virtualization settings confirmed unconfirmed; read-only inspection only.

## Phase 1 — Shared Instruction Framework
**Status:** Complete — verified.

- Canonical AGENTS.md and Claude entry point (CLAUDE.md).
- Agent role and usage-limit policy.
- Official version compatibility record.
- Agent instruction-loading smoke tests passed for OpenCode, Codex, and Claude Code.

## Phase 2 — Blueprint Engine
**Status:** Complete — implemented and tested.

- Task classification and project validation contracts.
- Blueprint schema (Zod) and validator (rejects incomplete/invalid blueprints).
- Evidence indexing and acceptance criteria.
- One-shot Planner adapter contract.
- Immutable blueprint revisions with content hash.

## Phase 3 — Core Orchestrator
**Status:** Complete — implemented and tested.

- OpenCode implementation adapter.
- Codex one-shot planning adapter.
- Claude diff-only review adapter.
- Version detection, capability checks, timeout, cancellation, and quota-state handling.
- OpenCode Desktop integration contract.

## Phase 4 — Security and Approval Engine
**Status:** Complete — implemented and tested.

- Authenticated approval dashboard (loopback-only, session security, CSRF protection, rate limiting).
- Separate file-write and terminal approval brokers.
- Per-task workspace and trusted promotion workflow.
- Exact operation binding, content hash, expected target state, and single-use approvals.
- Project allowlists and sensitive exclusions.
- Windows execution-boundary capability and ACL feasibility probe (read-only; no system changes).
- Child-process containment and network-deny/allowlist validation design.
- Negative security tests (allow/deny/timeout/replay/disconnect) implemented at policy level.

## Phase 5 — Execution and Verification
**Status:** Complete — implemented and tested.

- Task workspace and state machine (13 states, invalid transitions rejected).
- Git worktree lifecycle (GitService with argument-array execution, read-only vs approval-gated ops).
- Local test/build/static-analysis runner (VerificationEngine).
- Diff capture and optional reviewer (Claude adapter).
- Final evidence report (audit log, metadata-only).

## Phase 6 — Production Validation
**Status:** Complete — implemented and tested (policy level; OS-enforced tests require disposable VM).

- End-to-end tests for allow/deny/timeout/replay/disconnect.
- Symlink, junction, reparse-point, hard-link, and path traversal tests (documented as requiring disposable VM).
- Process-tree cancellation tests.
- Network-egress denial tests (documented as requiring OS enforcement).
- Broker atomic-promotion and TOCTOU tests (design documented).
- Agent quota and missing-executable tests.
- Security audit, metadata-only logging, recovery validation, artifact integrity.
- Release checklist.

## Phase gates
Each phase ends with changed-file summary, tests/evidence, security findings, known limitations, Git checkpoint recommendation, and an explicit approval gate. Do not automatically start the next phase.
