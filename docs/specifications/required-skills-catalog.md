# SpecWeft Skill Catalog

**Status:** 23 project-owned skill definitions saved. They are not yet confirmed as automatically discoverable by the installed OpenCode version and do not prove that the described controls are implemented.

## Purpose
This catalog defines reusable specialist instructions required to build and verify the SpecWeft MVP. Each skill lives at `skills/<skill-name>/SKILL.md`.

## Core engineering
- [made-in-zinjira-architecture](../../skills/made-in-zinjira-architecture/SKILL.md) — architecture, module boundaries, trust boundaries and ADRs.
- [made-in-zinjira-blueprint-engine](../../skills/made-in-zinjira-blueprint-engine/SKILL.md) — structured blueprint generation and validation.
- [made-in-zinjira-task-orchestrator](../../skills/made-in-zinjira-task-orchestrator/SKILL.md) — task lifecycle, state machine, cancellation and recovery.
- [made-in-zinjira-agent-adapters](../../skills/made-in-zinjira-agent-adapters/SKILL.md) — OpenCode, optional Codex Planner and Claude Reviewer adapters.
- [made-in-zinjira-workspace-manager](../../skills/made-in-zinjira-workspace-manager/SKILL.md) — task-scoped workspace and artifact lifecycle.
- [made-in-zinjira-policy-engine](../../skills/made-in-zinjira-policy-engine/SKILL.md) — default-deny policy evaluation.

## Security engineering
- [windows-security-engineering](../../skills/windows-security-engineering/SKILL.md) — Windows-native controls and isolation feasibility.
- [made-in-zinjira-file-approval](../../skills/made-in-zinjira-file-approval/SKILL.md) — exact file-operation approval and trusted promotion.
- [made-in-zinjira-terminal-approval](../../skills/made-in-zinjira-terminal-approval/SKILL.md) — exact command approval and broker execution.
- [secure-process-supervision](../../skills/secure-process-supervision/SKILL.md) — process tree, timeout, cancellation and resource control.
- [secure-path-validation](../../skills/secure-path-validation/SKILL.md) — Windows canonical path and reparse-point validation.
- [made-in-zinjira-audit-logging](../../skills/made-in-zinjira-audit-logging/SKILL.md) — privacy-preserving audit events.

## Testing and verification
- [made-in-zinjira-unit-testing](../../skills/made-in-zinjira-unit-testing/SKILL.md) — deterministic module tests.
- [made-in-zinjira-security-testing](../../skills/made-in-zinjira-security-testing/SKILL.md) — threat-driven adversarial tests.
- [made-in-zinjira-e2e-testing](../../skills/made-in-zinjira-e2e-testing/SKILL.md) — complete workflow tests.
- [windows-compatibility-testing](../../skills/windows-compatibility-testing/SKILL.md) — actual Windows compatibility validation.
- [made-in-zinjira-verification-engine](../../skills/made-in-zinjira-verification-engine/SKILL.md) — approved quality-gate orchestration.
- [made-in-zinjira-diff-review](../../skills/made-in-zinjira-diff-review/SKILL.md) — optional, bounded Git diff review.

## UI and delivery
- [made-in-zinjira-control-center-ui](../../skills/made-in-zinjira-control-center-ui/SKILL.md) — OpenCode-centered control experience.
- [made-in-zinjira-approval-ui](../../skills/made-in-zinjira-approval-ui/SKILL.md) — explicit approval interaction.
- [made-in-zinjira-brand-system](../../skills/made-in-zinjira-brand-system/SKILL.md) — existing SpecWeft visual identity.
- [made-in-zinjira-packaging](../../skills/made-in-zinjira-packaging/SKILL.md) — local Windows packaging and startup.
- [made-in-zinjira-release-engineering](../../skills/made-in-zinjira-release-engineering/SKILL.md) — release readiness and artifact integrity.

## Governance and activation
- These are project-owned instruction files, not separately installed ChatGPT plugins.
- Before enabling automatic loading, verify the current OpenCode skill-discovery convention against the installed version. Do not assume a runtime-specific folder convention.
- Skills do not grant permissions. The policy engine, approval brokers and OS-level enforcement remain authoritative.
- Every skill inherits `AGENTS.md`, `policies/usage-limits.md`, the security model and the user's no-Windows-Sandbox/no-Hyper-V constraint.
- A skill can describe intended controls; implementation status must be verified against source code and tests.
- Do not enable any skill that instructs an agent to bypass approval or invoke unrestricted native tools.

## Recommended implementation order
1. Architecture, blueprint engine and task orchestrator.
2. Windows security engineering, secure path validation and process supervision.
3. File/terminal approval, policy engine and audit logging.
4. Agent adapters and workspace manager.
5. Unit, security, Windows compatibility and E2E tests.
6. Verification engine, UI, packaging and release engineering.
