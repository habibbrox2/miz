# Compatibility Report

## Preserved

- All source code and project history.
- Existing untracked work (DSH integration files).
- Persistent orchestration, worktree isolation, FIFO/locks, checkpoint/recovery, auto-resume, model guards.
- Existing tests and integrations.

## Changed (additive or alias-preserving)

- Package name: `specweft` -> `made-in-zinjira`.
- Bin alias `made-in-zinjira` added; `specweft` retained.
- Brand assets and governance docs added.
- Website scaffold added.
- Internal identifiers renamed to `made-in-zinjira` / `MADE_IN_ZINJIRA_` with legacy aliases:
  - MCP tools: `made-in-zinjira.*` primary; `specweft.*` still listed and callable.
  - Env vars: `MADE_IN_ZINJIRA_*` primary; `SPECWEFT_*` still accepted/emitted.
  - State/database: `made-in-zinjira/state/orchestration.json` and `made-in-zinjira.db`; existing `SpecWeft` / `specweft.db` data reused.
  - Session cookie: `made-in-zinjira_session`; legacy `specweft_session` still read and cleared on logout.
  - Plugin: `made-in-zinjira-task-orchestration.ts`; legacy `/specweft-resume` and `/specweft-stop` commands still accepted.
  - Native runner: `MadeInZinjiraSandboxRunner.cs/.exe`; legacy exe used as fallback.
  - Skills and policy skill catalog renamed to `made-in-zinjira-*`.

## Deferred

- Repository/org rename requires owner action.
