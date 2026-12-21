# Migration: SpecWeft / Made in Zinjira to MIZ

## Summary

Migrate the legacy SpecWeft and Made in Zinjira project identities to the MIZ short name under MIZ Bangladesh Labs while preserving all source code, history, and functionality.

## Principles

- No destructive migration.
- Preserve existing modified and untracked work.
- Maintain backward compatibility for existing configurations.
- Reversible via branch/rollback.

## Steps

1. Audit (completed).
2. Brand assets and documentation (completed).
3. Governance and security configuration (completed).
4. Package identity update to `miz` with backward-compatible bin aliases (completed).
5. Full code identifier rename to `miz` (completed; see backward compatibility below).
6. Repository rename to `miz` under `miz-bangladesh-labs` org (repo renamed to `habibbrox2/miz`; org transfer is an owner action).
7. Update remote origin after org/repo rename.

## Backward compatibility

- `made-in-zinjira` and `specweft` bin aliases retained.
- Legacy environment variables still accepted and emitted: `SPECWEFT_OPENCODE_PATH`, `SPECWEFT_CODEX_PATH`, `SPECWEFT_CLAUDE_PATH`, `SPECWEFT_TASK_ID`, `SPECWEFT_AGENT_SESSION_ID`, `SPECWEFT_AGENT_ROLE`.
- Legacy MCP tool names (`made-in-zinjira.*`, `specweft.*`) remain listed and callable as aliases of `miz.*`.
- Legacy session cookies `made-in-zinjira_session` and `specweft_session` are still read. Logout clears all cookie names.
- Existing state in `made-in-zinjira/`, `SpecWeft/`, `made-in-zinjira.db`, and `specweft.db` is reused when the new `miz` paths do not exist yet.
- Legacy slash commands `/made-in-zinjira-resume`, `/made-in-zinjira-stop`, `/specweft-resume`, and `/specweft-stop` still work as aliases of `/miz-resume` and `/miz-stop`.
- Legacy native runners `MadeInZinjiraSandboxRunner.exe` and `SpecWeftSandboxRunner.exe` are used as fallbacks when the new runner cannot be built.
- Existing config keys remain supported.
- Legacy identity documented.
