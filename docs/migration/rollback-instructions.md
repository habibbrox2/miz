# Rollback Instructions

If the migration must be reverted:

1. Checkout `main` (or `backup/pre-miz-2026-12-21`).
2. Delete the feature branch `feat/miz-bangladesh-labs-brand-ecosystem`.
3. Restore untracked work from backup if needed.
4. Revert package.json name/bin changes.
5. Remove added brand/governance/website files if desired.

No data migration is performed; rollback is file-level only.
