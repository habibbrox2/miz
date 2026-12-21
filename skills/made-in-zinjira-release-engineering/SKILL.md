---
name: made-in-zinjira-release-engineering
description: "Coordinate versioning, checks, provenance, checksums, docs and approval-gated publication."
---

# Release readiness and integrity

## Purpose
Coordinate versioning, checks, provenance, checksums, docs and approval-gated publication.

## Workflow
Check branch/diff; run verification; inspect dependency/security reports; generate hashes and notes; prepare evidence; wait for explicit release approval.

## Security constraints
No commit/push/merge/publish/deploy/release without explicit user approval.

## Deliverables
Release checklist, notes, hashes, evidence and readiness report.

## Verification
Reproducibility, hash verification, dependency audit, version consistency and approval gate tests.

## Completion
Report inspected/changed files, exact tests and results, blockers, and residual risks. Distinguish design intent from implemented and verified behavior.
