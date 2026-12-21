---
name: made-in-zinjira-unit-testing
description: "Test pure functions and isolated module behavior."
---

# Focused deterministic unit tests

## Purpose
Test pure functions and isolated module behavior.

## Workflow
Derive tests from contracts; use existing stack; deterministic fixtures; assert success and failure; run focused suite; report exact command/results.

## Security constraints
Do not weaken production behavior for tests. A test is not passed unless executed successfully.

## Deliverables
Unit suite, reproducible command and findings.

## Verification
Boundary, invalid input, regression and deterministic repeatability tests.

## Completion
Report inspected/changed files, exact tests and results, blockers, and residual risks. Distinguish design intent from implemented and verified behavior.
