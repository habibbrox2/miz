# Security Findings

## Findings

- Host-native execution is not a sandbox; documented.
- Secret scanning/push protection require GitHub settings (owner action).
- Branch protection requires GitHub settings (owner action).
- Dependabot configured via .github/dependabot.yml.
- Least-privilege CI permissions already set (contents: read).

## Recommended GitHub settings

- Protect main: require PR reviews and CI checks.
- Enable secret scanning and push protection.
- Enable Dependabot alerts and code scanning.
- Configure CODEOWNERS review.
