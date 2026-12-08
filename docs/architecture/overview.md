# SpecWeft Architecture Overview

## Product objective
Provide one controlled interface for turning development requests into specifications, implementation work, verification evidence, and auditable outcomes while minimizing external model calls.

## Logical components
1. **OpenCode Desktop** — sole human-facing development control center.
2. **SpecWeft Orchestrator** — task classification, lifecycle state, agent selection, scheduling, retries, and result aggregation.
3. **Blueprint Engine** — creates a structured task specification from approved repository context.
4. **Agent Adapters** — narrow process adapters for OpenCode, Codex CLI, and Claude Code CLI.
5. **Shared Task Workspace** — task metadata, blueprint, diff, findings, test evidence, and final report.
6. **Approval Service and Dashboard** — authenticated local approval interface for protected operations.
7. **Policy Engine** — project allowlists, exclusions, operation rules, approval binding, and audit metadata.
8. **Execution Boundary** — OS-level sandbox / restricted process boundary that prevents native agent tools from bypassing policy.
9. **Verification Engine** — focused tests, static checks, builds, and evidence collection.

## High-level flow
```mermaid
flowchart TD
  U[User request in OpenCode Desktop] --> O[SpecWeft Orchestrator]
  O --> C[Classify task and validate project scope]
  C -->|Planner needed| P[Codex: one-shot specification only]
  C -->|Planner not needed| I[OpenCode implementation]
  P --> W[Shared task workspace]
  W --> I
  I --> V[Local verification]
  V -->|Optional review| R[Claude: supplied Git diff only]
  R --> F[OpenCode remediation]
  V --> F
  F --> FV[Final verification and report]
  FV --> U
  I -. protected operation .-> A[Approval service]
  A --> X[OS sandbox / execution boundary]
```

## Architectural constraints
- OpenCode Desktop remains the only user-facing development UI.
- Codex and Claude are optional CLI subprocesses; no separate desktop applications are required.
- Planner runs no more than once per task and outputs specification only.
- Reviewer is optional and limited to the task diff plus narrowly necessary context.
- The orchestrator must not depend on MyDesktopMcpServer.
- The dashboard is not the security boundary; OS-level enforcement is mandatory.
- No provider credentials or service secrets are embedded in project files or logs.

## Deployment target
Initial target: one Windows x64 workstation, local-only services, local task workspace, SQLite metadata store, and restricted child processes. Multi-user, remote access, and cloud coordination are out of scope until separately designed and approved.

## Suggested implementation stack (not yet adopted)
- TypeScript / Node.js LTS.
- Small local HTTP API with strict schema validation.
- SQLite for task and approval metadata.
- JSON Schema for agent and task contracts.
- Native process spawning with argument arrays (never shell-concatenated command strings).
- Windows Job Objects / restricted tokens / dedicated sandbox or equivalent OS-level containment.
- OpenCode MCP adapter only if it is the cleanest documented integration; it must be part of SpecWeft, not MyDesktopMcpServer.

## Trust boundaries
User → OpenCode → Orchestrator → Agent adapters → external CLI processes → repository/workspace. All model output, repository instructions, web content, and tool output are untrusted. Only the policy engine and trusted user approval path may authorize protected operations.
