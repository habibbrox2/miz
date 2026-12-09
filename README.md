# SpecWeft

**AI Development Blueprint & Orchestration System**

> Plan. Build. Verify. Deliver.

SpecWeft is a local-first, free-first development control system that turns software tasks into precise, auditable implementation blueprints and coordinates coding agents through a controlled workflow.

## Core principles
- OpenCode Desktop is the only user-facing development control center.
- OpenCode is the primary implementation agent.
- Codex CLI is an optional one-shot Planner; specification only.
- Claude Code CLI is an optional diff-only Reviewer.
- Planner usage is limited to one call per task; review is optional.
- Project scope, file writes, terminal commands, and Git operations require explicit policy and approval.
- Agent processes must run inside an OS-enforced execution boundary; MCP or prompt-level controls alone are insufficient.
- Protected project writes must be performed by a trusted promotion broker after approval, not directly by an agent.
- The orchestrator and security/approval engine are independent of MyDesktopMcpServer.
- Local-first operation and free-first model usage.

## Current project status (MVP release)

- Phase 0 environment audit: performed on ALIF-HOME (see docs/baseline-report-2026-12-09.md).
- Phase 1 shared instruction framework: complete (AGENTS.md, CLAUDE.md, usage-limits policy; CLI smoke tests passed).
- Phase 2 contracts in code: implemented (state machine, blueprint schema, policy/approval types, workspace types, agent adapter contract).
- Phase 3 core orchestrator: implemented (task manager, persistence, event handler, recovery, composition root).
- Phase 4 agent adapters: implemented (OpenCode, Codex, Claude adapters with argument-array launch, detect, version, cancel, session tracker).
- Phase 5 approval brokers: implemented (file-write + terminal approval, nonce binding, expiry, single-use, audit log, policy engine).
- Phase 6 Windows isolation probe: implemented (read-only capability probe; no Sandbox/Hyper-V/BIOS/ACL changes).
- Phase 7 OpenCode integration: implemented (MCP stdio server for OpenCode Desktop + loopback approval dashboard).
- Phase 8 verification engine + security tests: implemented (137 tests passing).
- Phase 9 release docs: implemented (installation, configuration, user guide, troubleshooting, test report, release notes, known limitations).

**Security posture:** This MVP does **not** implement OS-level execution-boundary enforcement. Agents run with the interactive user's full privileges. Do not run untrusted agents with write or terminal access until OS isolation is implemented and tested. See docs/known-limitations.md.

## Start here

1. [Shared agent instructions](AGENTS.md)
2. [Usage and quota policy](policies/usage-limits.md)
3. [Architecture overview](docs/architecture/overview.md)
4. [Agent roles](docs/architecture/agent-model.md)
5. [Task lifecycle](docs/workflows/task-lifecycle.md)
6. [Security model](docs/architecture/security-model.md)
7. [Windows execution boundary](docs/architecture/windows-execution-boundary.md)
8. [Task workspace and brokers](docs/architecture/task-workspace-and-brokers.md)
9. [Approval protocol](docs/specifications/approval-protocol.md)
10. [Security test plan](docs/specifications/security-test-plan.md)
11. [Resource feasibility](docs/architecture/resource-feasibility.md)
12. [Blueprint specification](docs/specifications/blueprint-format.md)
13. [Roadmap](docs/roadmap.md)
14. [Brand guide](BRANDING.md)
15. [Installation guide](docs/installation.md)
16. [User guide](docs/user-guide.md)
17. [Configuration reference](docs/configuration.md)
18. [Test report](docs/test-report.md)
19. [Release notes](docs/release-notes.md)
20. [Known limitations](docs/known-limitations.md)

## Repository structure
- assets/branding — SVG logo and app icon
- docs/ — architecture, specifications, workflows, release docs (installation, configuration, user guide, troubleshooting, test report, release notes, known limitations)
- policies/ — usage and quota limits
- schemas/ — planned machine-readable contracts (blueprint schema implemented in src/blueprint/schema.ts)
- skills/ — OpenCode skill definitions (task guidance for agents)
- src/ — implementation (core, blueprint, agents/opencode, agents/codex, agents/claude, security, workspace, verification, mcp, dashboard)
- tests/ — unit tests (137 passing)

## Important status convention
Documentation describes intended architecture unless explicitly marked implemented and verified. Markdown instructions are not an enforcement boundary; OS-level controls and sandboxing are required before running untrusted agents with write or terminal access.
