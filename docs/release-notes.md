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
| Audit log (metadata-only) | Implemented (types) |
| Verification engine (run checks, capture evidence, no false positives) | Implemented + tested |
| OpenCode adapter (argument-array launch, detect, version, cancel, isRunning) | Implemented + tested |
| OpenCode session tracker | Implemented (types) |
| MCP server (stdio) for OpenCode Desktop integration | Implemented + tested |
| Windows isolation capability probe (read-only, no system changes) | Implemented + tested |
| 92 unit tests across 11 test files | Implemented + passing |

### What is NOT implemented (see docs/known-limitations.md)

- OS-level execution boundary / sandbox (restricted token, NTFS ACL, Job Object)
- Authenticated approval dashboard
- Codex Planner and Claude Reviewer adapters
- Git worktree / diff integration
- Durable encrypted metadata storage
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

**This MVP does not provide a security boundary.** Agents run with the interactive user's full privileges. Approvals and policy are software controls only and can be bypassed by native agent tools. Do **not** run untrusted agents with write or terminal access until OS-level isolation is implemented and tested. See `docs/known-limitations.md`.

### Branding

- Tagline: Plan. Build. Verify. Deliver.
- Colors: Deep Navy, Electric Cyan, Electric Blue, Violet Gradient
- Assets: `assets/branding/specweft-logo.svg`, `assets/branding/specweft-icon.svg`
