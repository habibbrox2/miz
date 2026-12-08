---
name: specweft-architecture
description: "Define module boundaries, trust boundaries, interfaces, dependencies, deployment topology and ADRs."
---

# Architecture design

## Purpose
Define module boundaries, trust boundaries, interfaces, dependencies, deployment topology and ADRs.

## Workflow
Inspect code/docs; propose the smallest change; document contracts and flows; assess security, reliability, performance and Windows compatibility.

## Security constraints
Preserve standalone separation from MyDesktopMcpServer. Never describe planned components as implemented.

## Deliverables
Architecture map, interfaces, ADRs, risks and acceptance criteria.

## Verification
Check dependency direction, forbidden coupling, trust boundaries and code/document consistency.

## Completion
Report inspected/changed files, exact tests and results, blockers, and residual risks. Distinguish design intent from implemented and verified behavior.
