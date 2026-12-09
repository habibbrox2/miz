# Agent Roles and Contracts

## OpenCode Desktop — Control Center
- Receives user requests and displays task status/results.
- Initiates SpecWeft task orchestration.
- Presents approval requests and final evidence.
- Does not delegate user approval to an AI agent.

## OpenCode — Primary Implementer
- Implements approved scope.
- Reads the task blueprint and relevant project instructions.
- Uses isolated worktrees/branches by default.
- Runs focused tests and reports exact evidence.
- Does not commit, push, merge, deploy, or perform destructive migrations without explicit authorization.
- **Adapter:** Implemented (`src/agents/opencode/adapter.ts` + `session.ts`), 8 unit tests passing.

## Codex CLI — Optional Planner
- Runs at most once per task.
- Produces a technical specification only.
- Must not edit files, create patches, execute implementation commands, or modify Git state.
- Receives only the minimum project context needed for planning.
- If unavailable or quota-limited, task pauses or proceeds without planning only when risk permits.
- **Adapter:** Implemented (`src/agents/codex/adapter.ts` + `session.ts`), 8 unit tests passing. Runs `codex <prompt>` with `--cwd`.

## Claude Code CLI — Optional Reviewer
- Review is not mandatory for every task.
- Receives only the task Git diff and directly relevant context.
- Reports findings with severity, file/line, impact, and remediation.
- Does not edit files or run implementation fixes.
- Never performs a full-project audit as part of routine diff review.
- **Adapter:** Implemented (`src/agents/claude/adapter.ts` + `session.ts`), 8 unit tests passing. Runs `claude --prompt <task>` with `--cwd`.

## Agent selection policy
| Task | Planner | Reviewer |
|---|---|---|
| Small / routine | No | No |
| Medium | Optional, max once | Optional |
| Complex | Optional, max once | Optional |
| Critical security / auth / data migration | Optional, max once | Strongly recommended, diff-only |

## Adapter requirements
- Use documented CLI interfaces and supported non-interactive modes.
- Use argument arrays and explicit working directories.
- Capture exit code, bounded stdout/stderr, duration, and process termination reason.
- Do not pass secrets through command-line arguments or logs.
- Set process timeout and cancellation behavior.
- Treat output as untrusted data.
- Detect missing executable, invalid version, authentication failure, quota errors, and unsupported options as distinct states.
- Never silently install or upgrade an agent.

## Missing-agent delegation
If a required CLI is absent:
1. Mark the dependency as `MISSING`.
2. Create a scoped installation task for the designated operator/user.
3. Include the official source, supported OS, required version range, and post-install verification commands.
4. Do not install it from the orchestrator.
5. Do not request credentials.
6. Re-check executable path, version, and authentication status after the operator completes installation.

## Adapter compatibility (ALIF-HOME)

| Adapter | CLI | Detect | Version | Start | Cancel | Interface validated |
|---|---|---|---|---|---|---|
| OpenCode | `opencode` | ✅ | ✅ | ✅ | ✅ | Unit-tested (mocked child_process) |
| Codex | `codex` | ✅ | ✅ | ✅ | ✅ | Unit-tested (mocked child_process) |
| Claude Code | `claude` | ✅ | ✅ | ✅ | ✅ | Unit-tested (mocked child_process) |

All adapters use argument arrays only — never shell string concatenation.
