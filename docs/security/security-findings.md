# Security Findings

## Findings

- Host-native execution is not a sandbox; documented.
- Secret scanning/push protection require GitHub settings (owner action).
- Branch protection is active: the `Protect Main` ruleset requires pull requests, blocks deletion and non-fast-forward pushes, and allows merge/squash/rebase merges.
- Dependabot configured via .github/dependabot.yml.
- Least-privilege CI permissions already set (contents: read).

## v0.3.0 UAB and enterprise security review

Full review: `docs/reviews/MIZ-UAB-Security-Review-2026-12-25.md`.

- Default-deny authorization for MCP handler invocation; schema validity never grants execution.
- Immutable approval context, defensive validation cache copies, and rejection of undeclared nested schema fields.
- Fail-closed identity token verification and backup verification.
- Exact tenant isolation, explicit project context, and DENY precedence for conditional rules.
- Secret redaction in model prompts and audit records, including imported audit events.
- No unresolved critical or high vulnerability remains in the reviewed module code. Remaining items are documented integration gates in `docs/known-limitations.md`.

## Recommended GitHub settings

- Protect main: require PR reviews and CI checks.
- Enable secret scanning and push protection.
- Enable Dependabot alerts and code scanning.
- Configure CODEOWNERS review.
