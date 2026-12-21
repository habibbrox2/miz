---
name: made-in-zinjira-policy-engine
description: "Centralize project allowlists, exclusions, operation permissions, agent capabilities and command rules."
---

# Default-deny policy evaluation

## Purpose
Centralize project allowlists, exclusions, operation permissions, agent capabilities and command rules.

## Workflow
Load validated policy; canonicalize paths; evaluate task/project/session; apply deny-first rules; explain decisions; version policy; invalidate stale approvals.

## Security constraints
Default deny. Exclude secrets, credentials, keys, certificates, dumps and unrelated paths. Policy is not OS enforcement.

## Deliverables
Policy schema, decision API, decision reason and audit metadata.

## Verification
Allow/deny precedence, malformed policy, aliases, mutation, TOCTOU and fail-closed tests.

## Completion
Report inspected/changed files, exact tests and results, blockers, and residual risks. Distinguish design intent from implemented and verified behavior.
