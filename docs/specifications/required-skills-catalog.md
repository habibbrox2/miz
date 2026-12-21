# MIZ Skill Catalog

**Status:** 23 project-owned skill definitions saved. They are not yet confirmed as automatically discoverable by the installed OpenCode version and do not prove that the described controls are implemented.

## Purpose
This catalog defines reusable specialist instructions required to build and verify the MIZ MVP. Each skill lives at `skills/<skill-name>/SKILL.md`.

## Core engineering
- [miz-architecture](../../skills/miz-architecture/SKILL.md) — architecture, module boundaries, trust boundaries and ADRs.
- [miz-blueprint-engine](../../skills/miz-blueprint-engine/SKILL.md) — structured blueprint generation and validation.
- [miz-task-orchestrator](../../skills/miz-task-orchestrator/SKILL.md) — task lifecycle, state machine, cancellation and recovery.
- [miz-agent-adapters](../../skills/miz-agent-adapters/SKILL.md) — OpenCode, optional Codex Planner and Claude Reviewer adapters.
- [miz-workspace-manager](../../skills/miz-workspace-manager/SKILL.md) — task-scoped workspace and artifact lifecycle.
- [miz-policy-engine](../../skills/miz-policy-engine/SKILL.md) — default-deny policy evaluation.

## Security engineering
- [windows-security-engineering](../../skills/windows-security-engineering/SKILL.md) — Windows-native controls and isolation feasibility.
- [miz-file-approval](../../skills/miz-file-approval/SKILL.md) — exact file-operation approval and trusted promotion.
- [miz-terminal-approval](../../skills/miz-terminal-approval/SKILL.md) — exact command approval and broker execution.
- [secure-process-supervision](../../skills/secure-process-supervision/SKILL.md) — process tree, timeout, cancellation and resource control.
- [secure-path-validation](../../skills/secure-path-validation/SKILL.md) — Windows canonical path and reparse-point validation.
- [miz-audit-logging](../../skills/miz-audit-logging/SKILL.md) — privacy-preserving audit events.

## Testing and verification
- [miz-unit-testing](../../skills/miz-unit-testing/SKILL.md) — deterministic module tests.
- [miz-security-testing](../../skills/miz-security-testing/SKILL.md) — threat-driven adversarial tests.
- [miz-e2e-testing](../../skills/miz-e2e-testing/SKILL.md) — complete workflow tests.
- [windows-compatibility-testing](../../skills/windows-compatibility-testing/SKILL.md) — actual Windows compatibility validation.
- [miz-verification-engine](../../skills/miz-verification-engine/SKILL.md) — approved quality-gate orchestration.
- [miz-diff-review](../../skills/miz-diff-review/SKILL.md) — optional, bounded Git diff review.

## UI and delivery
- [miz-control-center-ui](../../skills/miz-control-center-ui/SKILL.md) — OpenCode-centered control experience.
- [miz-approval-ui](../../skills/miz-approval-ui/SKILL.md) — explicit approval interaction.
- [miz-brand-system](../../skills/miz-brand-system/SKILL.md) — existing MIZ visual identity.
- [miz-packaging](../../skills/miz-packaging/SKILL.md) — local Windows packaging and startup.
- [miz-release-engineering](../../skills/miz-release-engineering/SKILL.md) — release readiness and artifact integrity.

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
