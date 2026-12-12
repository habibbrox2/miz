# SpecWeft Release Notes

## MVP Release (initial)

**SpecWeft — AI Development Blueprint & Orchestration System**  
**Plan. Build. Verify. Deliver.**

### What's new

This is the first functional release of SpecWeft. It implements the complete contract layer and a verified test suite on Windows 10 x64.

### Components implemented

| Component | Status |
|---|---|
| Task state machine (13 states, invalid transitions rejected) | Implemented + tested |
| Task manager (CRUD, transitions, cancel, fail, planner limit) | Implemented + tested |
| Persistence layer (sql.js SQLite, in-memory, exportable) | Implemented + tested |
| Blueprint schema (Zod, all spec fields) + validator | Implemented + tested |
| Workspace contract (input/workspace/output/approvals/logs/evidence/review) | Implemented (types) |
| Policy engine (default-DENY, allowlist, exclusions, command policy, agent permissions) | Implemented + tested |
| Approval brokers (file write, terminal command; nonce, expiry, binding, single-use) | Implemented + tested |
| Approval manager (lifecycle proposed→pending→approved\|denied→expired→consumed\|cancelled) | Implemented + tested |
| Audit log (metadata-only) | Implemented + tested |
| Verification engine (run checks, capture evidence, no false positives) | Implemented + tested |
| OpenCode adapter (argument-array launch, detect, version, cancel, isRunning) | Implemented + tested |
| Codex CLI adapter (planner role, spec output only) | Implemented + tested |
| Claude Code CLI adapter (reviewer role, diff-only) | Implemented + tested |
| MCP server (stdio) for OpenCode Desktop integration | Implemented + tested |
| Loopback approval dashboard (auth, CSRF, rate limit, session expiry/revocation) | Implemented + tested |
| Windows isolation capability probe (read-only, no system changes) | Implemented + tested |
| Git service (argument-array execution, read-only vs approval-gated ops) | Implemented + tested |
| 137 unit tests across 15 test files | Implemented + passing |

### What is NOT implemented (see docs/known-limitations.md)

- OS-level execution boundary / sandbox (restricted token, NTFS ACL, Job Object)
- Git worktree lifecycle enforcement (GitService exists; OS-enforced worktree isolation pending)
- Durable encrypted metadata storage (in-memory SQLite; exportable but not auto-persisted)
- Secret management

### Technology

- TypeScript 5.9.3 (strict), NodeNext modules
- Node.js 24.22.1
- sql.js 1.17.0 (pure-JS SQLite)
- zod 3.25.76 (schema validation)
- uuid 11.1.1 (IDs)
- @modelcontextprotocol/sdk 1.32.2 (MCP)
- vitest 2.1.9 (testing)

### Security posture

**This release uses host-native execution, not a sandbox.** Agents and commands run with the current user's permissions. Approvals and policy are application-level workflow controls and native agent tools may bypass them. Use only trusted agents, repositories, skills, and MCP servers. Use a separate OS account or real OS isolation when strong containment is required. See `docs/architecture/host-native-execution.md` and `docs/known-limitations.md`.

### Branding

- Tagline: Plan. Build. Verify. Deliver.
- Colors: Deep Navy, Electric Cyan, Electric Blue, Violet Gradient
- Assets: `assets/branding/specweft-logo.svg`, `assets/branding/specweft-icon.svg`
