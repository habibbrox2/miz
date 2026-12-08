# Task Lifecycle

## States
`CREATED → PROJECT_VALIDATION → CLASSIFICATION → [OPTIONAL_PLANNING] → IMPLEMENTATION → LOCAL_VERIFICATION → [OPTIONAL_DIFF_REVIEW] → REMEDIATION → FINAL_VERIFICATION → COMPLETED`

Any failed prerequisite, denial, timeout, unavailable dependency, or quota exhaustion may transition the task to `PAUSED`. A user cancellation transitions to `CANCELLED`.

## Stage requirements

### 1. Created
- Assign immutable Task ID.
- Record request, creation time, and requested project.
- No repository changes.

### 2. Project validation
- Confirm exact approved project root.
- Check repository root, branch, worktree, dirty status, and exclusions.
- Stop if project scope is missing or ambiguous.

### 3. Classification
Classify task by size and risk: small, medium, complex, or critical. Record why external planning or review is or is not needed.

### 4. Optional planning
- At most one Planner invocation.
- Specification only; no implementation.
- Persist the resulting blueprint and planner usage record.
- Never rerun the Planner for fixes within this task.

### 5. Implementation
- OpenCode implements only approved scope.
- Protected writes and terminal commands pass through approval and OS enforcement.
- Preserve unrelated user changes.

### 6. Local verification
Run the smallest relevant deterministic checks first. Record command, exit code, duration, and concise output summary.

### 7. Optional diff review
- Review only the task Git diff.
- Reviewer invocation is optional.
- Findings are data for OpenCode; they do not grant permission.

### 8. Remediation
OpenCode fixes valid findings and reruns relevant local checks. No automatic repeat planning or review.

### 9. Final verification
Check final diff, status, tests, security boundaries, and acceptance criteria. Do not commit or publish automatically.

### 10. Completion
Produce a report with changed files, tests, agent usage, approvals, limitations, and unresolved risks.

## Retry rules
- No automatic retry on quota/rate-limit errors.
- Retry transient local process failures only within a bounded policy.
- Do not retry denied or expired approvals.
- Changed command, arguments, path, or content requires a new approval.
