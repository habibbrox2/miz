# Phase 1 — Shared Instruction Framework

## Status

The canonical shared instructions and usage-limit policy are in place. All three CLI instruction-loading smoke tests passed. Phase 1 final acceptance remains **BLOCKED** on Codex tool-call compatibility and Claude Code default-model discovery.

This phase does not implement the orchestrator, approval service, MCP server, OS sandbox, or CLI installers.

## Instruction discovery

- `AGENTS.md` is the canonical shared instruction source for OpenCode and Codex.
- `CLAUDE.md` is the Claude Code entry point and explicitly requires reading `AGENTS.md`.
- Keep agent-specific instructions minimal; do not duplicate the full policy.
- OpenCode, Codex, and Claude Code each read the shared Planner policy in controlled read-only smoke tests on 2026-12-08.

## Roles

- OpenCode Desktop: sole user-facing control center.
- OpenCode CLI/agent: primary implementation agent.
- Codex CLI: optional one-shot Planner; specification only.
- Claude Code CLI: optional independent Reviewer; diff-only.
- SpecWeft orchestrator: future task lifecycle and adapters; not yet implemented.
- SpecWeft security/approval engine: future independent enforcement layer; not yet implemented.

## Task lifecycle contract

CREATED → PROJECT_VALIDATION → CLASSIFICATION → [OPTIONAL PLANNING, max once] → IMPLEMENTATION → LOCAL_VERIFICATION → [OPTIONAL DIFF_REVIEW] → REMEDIATION → FINAL_VERIFICATION → COMPLETED.

A denied or unavailable prerequisite moves the task to PAUSED. A review finding does not authorize another planning call. Critical work that skips independent review must disclose residual risk.

## Verified instruction-loading smoke tests

| CLI | Entry point | Result |
|---|---|---|
| OpenCode | `AGENTS.md` | PASS — plan agent explicitly read AGENTS.md and returned Planner maximum = 1; exit 0 |
| Codex CLI | `AGENTS.md` | PASS — returned Planner maximum = 1 and the no-repeat rule; exit 0 |
| Claude Code CLI | `CLAUDE.md` → `AGENTS.md` | PASS with `--model sonnet` — returned Planner maximum = 1 and cited AGENTS.md; exit 0 |

All instruction-loading probes were read-only. They did not ask the agents to edit project files.

## Extended compatibility checks

### Claude Code model discovery

- `/model` displayed the built-in selectors: sonnet, opus, haiku, fable, best, sonnet[1m], opus[1m], fable[1m], opusplan, and default.
- The Sonnet alias resolved to the configured MiniMax model and completed the instruction-loading test successfully through CCR.
- The configured Nemotron main model and the configured Opus model produced `unrecognized_model` SDK diagnostics when selected directly/default.
- Result: model selector discovery is available, but the default/main model mapping is not fully accepted. Sonnet is the verified working selection. Other tiers are not yet verified.

### Codex tool-call compatibility

- Codex text generation and shared-instruction loading both passed through CCR.
- A read-only shell-tool probe reached the NVIDIA provider, but Codex rejected the returned tool call locally because its arguments included `justification` without the required `sandbox_permissions`.
- The requested command did not execute and no marker was returned.
- Result: **BLOCKED**. Do not bypass sandboxing or approvals to make this test pass. Resolve the Codex tool-call schema / CCR adapter compatibility in a separate approved task.

## Phase 1 acceptance criteria

- [x] One canonical instruction file is shared across supported agents.
- [x] Agent roles and boundaries are explicit.
- [x] Planner is limited to one specification-only call per task.
- [x] Review is optional and diff-only.
- [x] Quota exhaustion and no-bypass behavior are documented.
- [x] User approval is separate from agent planning/review.
- [x] Official version baseline and local installation findings are recorded.
- [x] Instructions are loaded by OpenCode, Codex, and Claude Code in controlled read-only smoke tests.
- [x] Codex command shim resolves to the verified installed executable.
- [ ] Claude Code default/main model selector works without an `unrecognized_model` diagnostic.
- [ ] Codex read-only tool invocation executes successfully through the configured CCR route.
- [ ] Final acceptance review of all Phase 1 artifacts and residual risks.

## Not in scope for this phase

- No package installation or CLI upgrades.
- No additional global CLI shim or PATH changes.
- No project source-code implementation.
- No MCP server or local dashboard creation.
- No claim that Markdown instructions enforce OS-level permissions.
- No Git commit, push, or merge.

## Next gate

Resolve the Claude Code default model mapping and Codex tool-call schema compatibility without disabling security controls. Then run the final Phase 1 acceptance review. CLI upgrades remain a separate decision and are not required to resolve these compatibility blockers.
