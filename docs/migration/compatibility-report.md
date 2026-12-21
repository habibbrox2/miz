# Compatibility Report

## Preserved

- All source code and project history.
- Existing untracked work (DSH integration files).
- Persistent orchestration, worktree isolation, FIFO/locks, checkpoint/recovery, auto-resume, model guards.
- Existing tests and integrations.

## Changed (additive)

- Package name: `specweft` -> `made-in-zinjira`.
- Bin alias `made-in-zinjira` added; `specweft` retained.
- Brand assets and governance docs added.
- Website scaffold added.

## Deferred

- Full internal identifier rename (`specweft` -> `made-in-zinjira` in source) deferred to a separate PR to avoid breaking tests.
- Repository/org rename requires owner action.
