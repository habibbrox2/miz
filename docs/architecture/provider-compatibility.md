# Provider Compatibility Matrix

**Environment:** ALIF-HOME (Windows 64-bit)  
**Verified:** 2026-12-08  
**Scope:** OpenCode CLI, Claude Code CLI, Codex CLI, and the existing Claude Code Router (CCR) gateway.

## Verified client paths

| Client | Provider / route | Configured model | Text / instruction test | Tool-call test |
|---|---|---|---|---|
| OpenCode | Built-in OpenCode provider | `opencode/nemotron-3.5-lightning-free` | PASS — SpecWeft instruction read and policy answer, exit 0 | Not required for this smoke test |
| Claude Code | CCR profile: Claude Code → NVIDIA | Main: `nvidia/nvidia/nemotron-3-ultra-550b-a55b`; Sonnet alias: `nvidia/minimaxai/minimax-m3.1-flash` | PASS with `--model sonnet`; read CLAUDE.md/AGENTS.md and returned the Planner limit, exit 0 | Not tested |
| Codex CLI | Custom provider `claude-code-router` → CCR → NVIDIA | `nvidia/nvidia/nemotron-3-ultra-550b-a55b` | PASS — read AGENTS.md policy and returned Planner limit, exit 0 | BLOCKED — tool invocation was rejected by the local Codex tool runner before the requested read-only shell command executed |

## Claude Code /model discovery

Running the `/model` command in print mode reported the current model and these built-in selectors:

- `sonnet`, `opus`, `haiku`, `fable`, `best`, `sonnet[1m]`, `opus[1m]`, `fable[1m]`, `opusplan`, `default`.

This is the Claude Code selector list, not a complete provider catalog.

Observed behavior:
- `--model sonnet` resolved to `nvidia/minimaxai/minimax-m3.1-flash`; CCR recorded HTTP 200 and Claude Code successfully read the repository instructions.
- The configured main model `nvidia/nvidia/nemotron-3-ultra-550b-a55b` produced an `unrecognized_model` SDK diagnostic when selected directly or used as the implicit default.
- `--model default` resolved to the configured Opus model `nvidia/mistralai/mistral-large-4-1t-a52b`, which also produced an `unrecognized_model` diagnostic.
- Therefore, the Claude Code selector menu is available and the Sonnet route is verified, but the configured default / main model mapping is not fully compatible. Do not treat the main/default route or all tiers as verified.

## Codex provider and tool-call compatibility

- Provider ID: `claude-code-router`
- Base URL: `http://127.0.0.1:3456/v1`
- Codex client setting: `wire_api = "responses"`
- Selected model: `nvidia/nvidia/nemotron-3-ultra-550b-a55b`
- CCR recorded successful text-completion requests with HTTP 200.
- The read-only shell-tool compatibility probe reached the NVIDIA provider and received HTTP 200, but Codex rejected the generated tool call locally with: `justification requires an explicit sandbox_permissions; use sandbox_permissions: "require_escalated" ... or omit justification.`
- The requested shell marker was not emitted; no read/write command was executed. This is a tool-call schema/adapter compatibility failure, not a text-generation failure.
- Do not enable unsandboxed execution or bypass approvals to work around this error.
- Codex built-in CCR routing remains disabled. No CCR database, provider catalog, routing rule, or gateway service configuration was changed.

## OpenCode instruction loading

- Global default model: `opencode/nemotron-3.5-lightning-free`
- The SpecWeft `plan` agent explicitly read `AGENTS.md`, correctly returned the one-Planner-per-task rule, and exited with code 0.
- Existing Respan, Liquid, InferAll provider definitions and MCP server definitions were preserved.

## Shared instruction smoke-test results

| CLI | Instruction entry point | Observed result | Status |
|---|---|---|---|
| OpenCode | `AGENTS.md` | Explicitly read file; returned Planner maximum = 1 | PASS |
| Codex | `AGENTS.md` | Returned Planner maximum = 1 and cited the no-repeat rule | PASS |
| Claude Code | `CLAUDE.md` → `AGENTS.md` | Returned Planner maximum = 1 and cited `AGENTS.md` lines | PASS with Sonnet alias |

The instruction-loading checks were read-only. No repository source files were modified by the agents.

## CCR and protocol notes

- Installed CCR version: `3.1.5`.
- CCR NVIDIA provider uses the `openai_chat_completions` upstream capability.
- Codex client configuration says `wire_api = "responses"`; CCR logs show the request handled through its chat-completions route. Text completion is verified; tool-call conversion is not.
- No CCR database, provider catalog, routing rule, or gateway service configuration was changed.

## Quota and usage notes

- The successful Claude Code Sonnet instruction test completed with exit code 0; CCR recorded successful upstream HTTP 200 responses.
- The successful Codex instruction test completed with exit code 0.
- OpenCode used the OpenCode free model. Provider-side quota and rate limits remain applicable; free availability does not guarantee uninterrupted service.
- Tool-call compatibility probing generated a large model request. Avoid repeating it until the adapter/schema issue has been addressed.
- No claim is made that NVIDIA NIM or any other upstream provider is unlimited or permanently free.

## Backup and rollback

Before the approved configuration edits, four files were copied to:

`C:\Users\hrhab\SpecWeft-config-backups\20261208-193246`

Backed-up files:
- OpenCode global `opencode.json`
- Claude Code `settings.json`
- Codex `config.toml`
- npm `codex.cmd` shim

The backup directory contains pre-change and post-change SHA-256 manifests. Restore only the specific file that needs rollback; do not overwrite unrelated later changes.

## Explicitly out of scope

- CLI upgrades or software installations
- CCR configuration/database changes
- Credential rotation or authentication changes
- Codex built-in routing toggle changes
- Git commits, pushes, merges, or releases
- Changes to other projects or MCP server configuration


## High-cost tool-call probe observation

The failed Codex tool-call probe was recorded by CCR with **529,263 input tokens** and 85 output tokens. The upstream request returned HTTP 200, but the local Codex tool runner rejected the tool-call arguments before executing the requested shell command. Treat this as an anomalous context/tool-schema expansion. Do not repeat the probe until the adapter issue and token expansion are understood.
