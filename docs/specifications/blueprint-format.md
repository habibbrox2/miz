# Task Blueprint Specification

## Purpose
A blueprint is the single reusable implementation contract produced before coding when planning is warranted. It is not a code patch.

## Required artifact set
```text
workspace/tasks/<task-id>/
├── task.json
├── blueprint.md
├── context/
│   └── evidence-index.md
├── review/
│   └── findings.md          # optional
├── verification/
│   ├── test-plan.md
│   └── results.md
└── final-report.md
```

## Required blueprint sections
1. Objective and measurable outcome
2. Scope: included and excluded
3. Existing behavior and evidence
4. Requirements and constraints
5. Target files, components, and symbols
6. Proposed architecture and data flow
7. Exact implementation steps
8. Code-level specifications and interfaces
9. API, database, schema, and migration changes (or explicitly none)
10. Security, privacy, and authorization
11. Error handling and recovery
12. Edge cases
13. Test strategy and exact acceptance criteria
14. Regression risks
15. Rollback strategy
16. Ready-to-use OpenCode implementation prompt

## Evidence rules
- Identify file paths and symbols; include line ranges when known.
- Distinguish verified facts, assumptions, and open questions.
- Never invent current behavior, APIs, schemas, or test results.
- Include only context necessary for the task.
- Do not include secrets or sensitive file contents.

## Task metadata minimum
- Task ID, project ID, task title, classification, status.
- Created/updated timestamps.
- Approved project root and base Git commit.
- Planner invocation count (0 or 1).
- Optional reviewer invocation count.
- Agent versions and executable paths.
- Blueprint version and content hash.
- Acceptance criteria and verification status.

## Change control
The blueprint is immutable after approval. If scope changes materially, create a new task or explicit blueprint revision with user authorization. Do not call the Planner again automatically.
