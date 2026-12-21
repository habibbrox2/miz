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
5. Full code identifier rename (deferred; requires dedicated PR to avoid breaking tests).
6. Repository rename to `made-in-zinjira` under `miz-bangladesh-labs` org (owner action).
7. Update remote origin after org/repo rename.

## Backward compatibility

- `specweft` bin alias retained.
- Existing config keys remain supported.
- Legacy identity documented.
