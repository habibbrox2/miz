# Compatibility Report

## Preserved

- All source code and project history.
- Existing untracked work (DSH integration files).
- Persistent orchestration, worktree isolation, FIFO/locks, checkpoint/recovery, auto-resume, model guards.
- Existing tests and integrations.

## Current identity (MIZ)

- Package name: `miz`.
- Bin names: `miz` primary; `made-in-zinjira` and `specweft` retained as aliases.
- MCP server name: `miz`; primary MCP tools: `miz.*`.
- Env vars: `MADE_IN_ZINJIRA_*` primary; `SPECWEFT_*` still accepted/emitted.
- State/database: `miz/state/orchestration.json` and `miz.db`; existing `made-in-zinjira` / `SpecWeft` / `specweft.db` data reused.
- Session cookie: `miz_session`; legacy `made-in-zinjira_session` and `specweft_session` still read and cleared on logout.
- Plugin: `miz-task-orchestration.ts`; commands `/miz-resume` and `/miz-stop`; legacy `/made-in-zinjira-*` and `/specweft-*` commands still accepted.
- Native runner: `MizSandboxRunner.cs/.exe`; legacy `MadeInZinjiraSandboxRunner` and `SpecWeftSandboxRunner` exes used as fallbacks.
- Skills and policy skill catalog renamed to `miz-*`.

## Legacy aliases

- MCP tools: `made-in-zinjira.*` and `specweft.*` still listed and callable.
- Bin aliases: `made-in-zinjira` and `specweft`.

## Deferred

- Organization transfer to `miz-bangladesh-labs` requires owner action.
