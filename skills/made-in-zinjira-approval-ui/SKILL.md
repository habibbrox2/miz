---
name: made-in-zinjira-approval-ui
description: "Present exact file/command requests for deliberate approve/deny/revoke decisions."
---

# Approval interaction UI

## Purpose
Present exact file/command requests for deliberate approve/deny/revoke decisions.

## Workflow
Display identity, scope, diff or executable/argv/cwd, risk, side effects and expiry; require explicit action; show outcome and audit reference.

## Security constraints
No preselected approval or inferred consent. UI is not the security boundary; broker revalidates independently.

## Deliverables
Approval screens, decision flow and audit reference.

## Verification
CSRF, auth, expiry, revoke, replay, double-submit and stale request tests.

## Completion
Report inspected/changed files, exact tests and results, blockers, and residual risks. Distinguish design intent from implemented and verified behavior.
