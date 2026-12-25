# MIZ

**AI Development Blueprint & Orchestration System**

Official brand: **MIZ Bangladesh Labs** — Built in Bangladesh. Open to the World.

Founder: Hr Habib (https://github.com/habibbrox2)

Mission: Make intelligent software engineering accessible through open-source tools, autonomous AI agents, reusable engineering systems, and collaborative innovation.

> Plan. Build. Verify. Deliver.

MIZ is a local-first, free-first development control system that turns software tasks into precise, auditable implementation blueprints and coordinates coding agents through a controlled workflow.

## Core principles
- OpenCode Desktop is the only user-facing development control center.
- OpenCode is the primary implementation agent.
- Codex CLI is an optional one-shot Planner; specification only.
- Claude Code CLI is an optional diff-only Reviewer.
- Planner usage is limited to one call per task; review is optional.
- Project scope, file writes, terminal commands, and Git operations are policy-checked and approval-gated when routed through MIZ; native agent tools may bypass these workflows.
- Terminal commands routed through the MIZ approval broker run directly on the host (host-native mode); no separate sandbox or VM is required.
- Host-native execution is not a security boundary: child processes inherit the current user's OS permissions, and native agent tools may bypass the broker.
- Local-first operation and free-first model usage.

## Current project status (MVP release)

- Phase 0 environment audit: performed on ALIF-HOME (see docs/baseline-report-2026-12-09.md).
- Phase 1 shared instruction framework: complete (AGENTS.md, CLAUDE.md, usage-limits policy; CLI smoke tests passed).
- Phase 2 contracts in code: implemented (state machine, blueprint schema, policy/approval types, workspace types, agent adapter contract).
- Phase 3 core orchestrator: implemented (task manager, persistence, event handler, recovery, composition root).
- Phase 4 agent adapters: implemented (OpenCode, Codex, Claude adapters with argument-array launch, detect, version, cancel, session tracker).
- Phase 5 approval brokers: implemented (file-write + terminal approval, nonce binding, expiry, single-use, audit log, policy engine).
- Phase 6 host-native execution: implemented for brokered terminal commands (Node.js spawn, shell disabled, environment allowlist, output caps, timeout/process-tree termination); host capability probe is informational only.
- Phase 7 OpenCode integration: implemented (MCP stdio server for OpenCode Desktop + loopback approval dashboard).
- Phase 8 verification engine + security tests: implemented (243 tests currently pass in 29 files; see docs/test-report.md).
- Phase 9 release docs: implemented (installation, configuration, user guide, troubleshooting, test report, release notes, known limitations).
- v0.3.0: Universal Agent Bridge modules (tool registry, argument validator, protocol, model adapters, broker integration) and enterprise security modules (enterprise policy, RBAC, identity, policy isolation, risk scoring, audit, telemetry, disaster recovery) implemented and hardened. See docs/release-notes.md and docs/reviews/MIZ-UAB-Security-Review-2026-12-25.md.

**Security posture:** MIZ uses host-native process execution, not a sandbox. Commands run with the current user's permissions. Approval and policy checks apply only to operations routed through MIZ; native agent tools may bypass them. Use only trusted agents, repositories, skills, and MCP servers. See [host-native execution](docs/architecture/host-native-execution.md) and docs/known-limitations.md.

## Start here

1. [Shared agent instructions](AGENTS.md)
2. [Usage and quota policy](policies/usage-limits.md)
3. [Architecture overview](docs/architecture/overview.md)
4. [Agent roles](docs/architecture/agent-model.md)
5. [Task lifecycle](docs/workflows/task-lifecycle.md)
6. [Security model](docs/architecture/security-model.md)
7. [Host-native execution](docs/architecture/host-native-execution.md)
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
21. [Publishing guide](docs/publishing.md)
22. [GitHub Pages deployment guide](docs/github-pages-deployment.md)

## Intro agent short prompt

Use these concise prompts to interact with MIZ agents:

**OpenCode implementation** (primary):
```
/miz implement <task description>
```

**Codex planner** (one-shot, spec only):
```
/miz plan <task description>
```

**Claude reviewer** (optional, diff-only):
```
/miz review <task ID>
```

Follow AGENTS.md for role rules, planner limits, and approval requirements.

## Repository structure
- assets/branding — SVG logo and app icon
- docs/ — architecture, specifications, workflows, release docs (installation, configuration, user guide, troubleshooting, test report, release notes, known limitations)
- policies/ — usage and quota limits
- schemas/ — planned machine-readable contracts (blueprint schema implemented in src/blueprint/schema.ts)
- skills/ — OpenCode skill definitions (task guidance for agents)
- src/ — implementation (core, blueprint, agents/opencode, agents/codex, agents/claude, security, workspace, verification, mcp, dashboard)
- tests/ — unit tests

## Important status convention
Documentation describes intended architecture unless explicitly marked implemented and verified. Markdown instructions, approval prompts, and MCP brokers are not enforcement boundaries. Host-native mode is intended for trusted local development only; use real OS isolation for untrusted agents or repositories.
