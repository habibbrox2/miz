# External Agent Usage and Quota Policy

## Purpose
Minimize quota consumption while retaining adequate engineering quality. This policy applies to every task orchestrated by SpecWeft.

## Default agent allocation

| Task class | OpenCode implementer | Codex planner | Claude reviewer |
|---|---:|---:|---:|
| Small / routine | Required | Never | Never |
| Medium | Required | Optional, max 1 call | Optional, diff-only |
| Complex | Required | Optional, max 1 call | Optional, diff-only |
| Critical security / data migration | Required | Max 1 call if used | Strongly recommended, diff-only |

## Hard limits
1. Planner calls per task: zero or one. A second call is prohibited unless the user explicitly creates and authorizes a new planning task.
2. Planner scope: specification only. No code changes, patches, or implementation.
3. Review is optional, not mandatory for every task.
4. Reviewer scope: Git diff only, with narrowly scoped context only when needed.
5. No automatic re-review after each remediation. OpenCode fixes findings and verifies locally.
6. Never run both external agents merely for reassurance. Use the smallest agent set that satisfies task risk.
7. Never use multiple accounts, keys, providers, or identities to evade limits.

## Quota exhaustion
- Stop the affected agent and preserve partial output.
- Do not repeatedly retry a provider that returned a quota/limit error.
- Continue with OpenCode only if the remaining work is within its approved scope and capability.
- Otherwise pause and ask the user to choose an authorized alternative or wait for reset.
- Record the limit event without credentials or sensitive prompt content.

## Context and token efficiency
- Send only a compact task brief, relevant paths, required evidence, constraints, and acceptance criteria.
- Do not send full repository contents to Planner or Reviewer by default.
- Reuse the approved blueprint for implementation; do not regenerate it for each fix.
- Prefer deterministic local checks over additional model calls.

## User control
Agent selection, planning, and review do not grant permission to write files, run commands, or change Git remotes. Operational approvals remain separate and explicit.
