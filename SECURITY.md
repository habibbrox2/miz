# Security Policy

## Supported versions

Security fixes are provided for the latest release on `main`.

## Reporting a vulnerability

Do not open a public issue for a security vulnerability. Report privately to the maintainers via GitHub Security Advisories or the contact email in the repository profile.

Include:
- Description of the issue.
- Steps to reproduce.
- Affected versions.
- Potential impact.

## Response

Maintainers will acknowledge receipt and work on a fix. Disclosure timelines follow coordinated disclosure.

## Security practices

- Protected branches require review and CI checks.
- Least-privilege GitHub Actions permissions.
- Secret scanning and push protection enabled where available.
- Dependabot enabled for dependencies.
- Code scanning enabled where available.

## Host-native execution notice

This project uses host-native process execution. It is not a sandbox. See `docs/architecture/host-native-execution.md`.
