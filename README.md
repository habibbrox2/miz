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

## Current project status
- Phase 0 environment audit: performed on ALIF-HOME.
- Phase 1 shared instruction framework: initial files created; CLI loading smoke tests remain.
- Phase 4 security architecture: Windows execution-boundary, task workspace/broker, approval-protocol, resource-feasibility, and security-test-plan designs documented; no enforcement implementation exists yet.
- BIOS virtualization settings remain unconfirmed. Windows Sandbox and Hyper-V role were read-only confirmed Disabled; Virtual Machine Platform is Enabled.
- Codex Desktop permission experiment: a scoped temporary file write completed without a visible pre-write approval prompt while Ask for approval was selected. Treat the native UI mode as insufficient evidence of SpecWeft enforcement; see docs/architecture/security-model.md.
- Orchestrator, approval dashboard, OS-level enforcement, adapters, and automated verification: not implemented yet.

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

## Repository structure
- assets/branding — SVG logo and app icon
- docs/architecture, docs/specifications, docs/workflows
- policies
- schemas — planned machine-readable contracts
- skills — planned reusable task skills
- src — future implementation
- tests — planned tests

## Important status convention
Documentation describes intended architecture unless explicitly marked implemented and verified. Markdown instructions are not an enforcement boundary; OS-level controls and sandboxing are required before running untrusted agents with write or terminal access.
