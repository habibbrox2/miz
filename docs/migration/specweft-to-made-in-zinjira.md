# Migration: SpecWeft to Made in Zinjira

## Summary

Migrate the SpecWeft project identity to Made in Zinjira under MIZ Bangladesh Labs while preserving all source code, history, and functionality.

## Principles

- No destructive migration.
- Preserve existing modified and untracked work.
- Maintain backward compatibility for existing configurations.
- Reversible via branch/rollback.

## Steps

1. Audit (completed).
2. Brand assets and documentation (completed in this branch).
3. Governance and security configuration (completed in this branch).
4. Package identity update with backward-compatible bin alias (completed).
5. Full code identifier rename (completed in this branch; see backward compatibility below).
6. Repository rename to `made-in-zinjira` under `miz-bangladesh-labs` org (owner action).
7. Update remote origin after org/repo rename.

## Backward compatibility

- `specweft` bin alias retained.
- Legacy environment variables still accepted and emitted: `SPECWEFT_OPENCODE_PATH`, `SPECWEFT_CODEX_PATH`, `SPECWEFT_CLAUDE_PATH`, `SPECWEFT_TASK_ID`, `SPECWEFT_AGENT_SESSION_ID`, `SPECWEFT_AGENT_ROLE`.
- Legacy MCP tool names (`specweft.*`) remain listed and callable as aliases of `made-in-zinjira.*`.
- Legacy session cookie `specweft_session` is still read. Logout clears both cookie names.
- Existing state in `SpecWeft/state/orchestration.json` and `specweft.db` is reused when the new Made in Zinjira paths do not exist yet.
- Legacy slash commands `/specweft-resume` and `/specweft-stop` still work as aliases of `/made-in-zinjira-resume` and `/made-in-zinjira-stop`.
- Legacy native runner `SpecWeftSandboxRunner.exe` is used as a fallback when the new runner cannot be built.
- Existing config keys remain supported.
- Legacy identity documented.
