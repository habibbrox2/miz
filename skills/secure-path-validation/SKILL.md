---
name: secure-path-validation
description: "Prevent traversal, aliasing, reparse-point escapes and unauthorized filesystem access."
---

# Windows path validation

## Purpose
Prevent traversal, aliasing, reparse-point escapes and unauthorized filesystem access.

## Workflow
Normalize drive/UNC paths; resolve canonical paths and reparse points; validate root containment safely; revalidate at operation time; reject ambiguous paths.

## Security constraints
Never rely on string-prefix checks. Deny UNC unless authorized. Fail closed on unresolved reparse points/access errors.

## Deliverables
Path validation API, canonical result and denial reason.

## Verification
Drive-relative, UNC, ADS, reserved names, case folding, dot segments, junction, symlink, long path and race tests.

## Completion
Report inspected/changed files, exact tests and results, blockers, and residual risks. Distinguish design intent from implemented and verified behavior.
