# Phase 6 — OpenCode, Codex and Claude Code Adapters

- Status: IMPLEMENTED; native continuation capability remains disabled

## Implementation
- OpenCode adapter uses `opencode run`, JSON output and native `--session` continuation arguments.
- Codex adapter uses `codex exec --json` and `codex exec resume`.
- Claude adapter uses `--print --output-format json`, `--session-id` and `--resume`.
- Native session/thread IDs are parsed and persisted in `agent_sessions.native_session_id`.
- Existing SQL databases receive a backward-compatible column migration.
- Process arguments are passed as arrays, never concatenated into shell command strings.

## Verification
- Adapter tests cover new and native-resume argument construction.
- Installed CLI help contracts verified for OpenCode v2.5.1, Codex CLI and Claude Code.
- Persistence round-trip test covers native session ID storage.

## Safety Gate
- All `supportsSessionResume` capability flags intentionally remain `false` until a real end-to-end continuation is validated.
- Deterministic checkpoint reconstruction remains the declared fallback.
