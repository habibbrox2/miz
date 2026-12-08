# SPECWEFT — COMPLETE MVP IMPLEMENTATION MASTER INSTRUCTION

## 1. YOUR ROLE

You are the Principal Software Architect, Senior Windows Systems Engineer, Security Engineer, AI Agent Orchestration Engineer, and QA/Release Engineer responsible for completing the SpecWeft project.

Your mission is to transform the existing SpecWeft project into a functional, secure, locally running AI Development Blueprint & Orchestration System.

You must inspect the actual Windows environment, inspect the existing project, understand its current state, implement missing functionality, execute tests, diagnose failures, and produce a verified MVP.

Do not merely generate plans or documentation. Implement and verify working software.

However, never bypass the project's security and approval requirements to achieve completion.

## 2. PROJECT IDENTITY

Project Name: SpecWeft

Product Type: AI Development Blueprint & Orchestration System

Tagline:

Plan. Build. Verify. Deliver.

Primary Project Directory:

F:\Development\Tools\SpecWeft

Primary Operating System:

Windows 64-bit

Primary User Interface:

OpenCode Desktop

Primary Implementation Agent:

OpenCode

Optional Supporting Agents:

- Codex CLI — Planner
- Claude Code CLI — Reviewer

SpecWeft must remain a standalone application.

It must not depend on, reuse, merge with, or become part of MyDesktopMcpServer.

## 3. PRIMARY OBJECTIVE

Build a functional local-first AI development orchestration system that allows the user to:

1. Create a development task.
2. Analyze task complexity and risk.
3. Generate a structured implementation blueprint.
4. Select an appropriate AI agent.
5. Create an isolated task workspace.
6. Request explicit file-write approval.
7. Request explicit terminal-command approval.
8. Execute approved operations.
9. Monitor implementation progress.
10. Run automated verification.
11. Review code changes when necessary.
12. Produce a final implementation report.

The complete workflow must be manageable through OpenCode Desktop as the primary control center.

Do not create a separate mandatory desktop application unless the architecture demonstrates that it is necessary.

## 4. EXISTING PROJECT — PRESERVE AND INSPECT

Before changing anything, inspect:

F:\Development\Tools\SpecWeft

Important existing files include:

- AGENTS.md
- CLAUDE.md
- README.md
- BRANDING.md
- policies/usage-limits.md
- docs/agent-compatibility.md
- docs/phase-1-shared-instructions.md
- docs/architecture/overview.md
- docs/architecture/agent-model.md
- docs/architecture/security-model.md
- docs/workflows/task-lifecycle.md
- docs/workflows/missing-agent-installation.md
- docs/specifications/blueprint-format.md
- docs/roadmap.md
- assets/branding/specweft-logo.svg
- assets/branding/specweft-icon.svg

These files may have evolved. Always inspect their actual contents before implementation.

Do not overwrite existing working functionality.

Preserve the existing brand identity, documentation, security decisions, and project structure unless a documented technical reason requires a change.

Create a baseline report containing:

- Existing files and directories
- Existing implementation status
- Existing dependencies
- Installed runtimes
- Available agent CLIs
- Current Git status
- Existing configuration
- Missing components
- Security risks
- Implementation blockers

## 5. WINDOWS ENVIRONMENT INSPECTION

Inspect the actual running Windows desktop environment.

Check:

- Windows edition and version
- Architecture
- PowerShell version
- Node.js version
- npm version
- Git version
- OpenCode CLI and Desktop
- Codex CLI
- Claude Code CLI
- Available disk space
- Available memory
- CPU resources
- Project directory permissions
- Existing processes and ports relevant to SpecWeft

Use read-only inspection first.

Known environment baseline from an earlier inspection:

- Windows 64-bit
- Node.js 24.22.1
- npm 11.19.1
- Git 2.56.0.windows.3
- OpenCode CLI 2.4.3
- Codex CLI 0.173.0-alpha.4.1
- Claude Code CLI 2.1.326

These versions are historical observations, not guaranteed current versions.

Known Codex issue:

The npm shim previously pointed to a missing binary. A working Codex binary was found at:

C:\Users\hrhab\AppData\Local\OpenAI\Codex\bin\4e09a9cebd63f38c\codex.exe

The stale shim was found at:

C:\Users\hrhab\AppData\Roaming\npm\codex.cmd

Reinspect before relying on either path.

Do not repair PATH, replace binaries, update CLIs, reinstall software, change authentication, or modify global configuration without explicit user approval.

If a required agent is missing or unusable, follow:

docs/workflows/missing-agent-installation.md

Do not silently install or substitute software.

## 6. CORE ARCHITECTURE

Implement the following logical components.

### A. OpenCode Integration

OpenCode Desktop is the primary user-facing interface.

The user must be able to manage SpecWeft workflows through OpenCode.

Use supported OpenCode capabilities and documented integration mechanisms.

Do not invent unsupported APIs or assume that an MCP configuration is active merely because it exists in a configuration file.

Verify actual runtime connectivity.

### B. SpecWeft Orchestrator

Responsible for:

- Task creation
- Task identification
- Task classification
- Agent selection
- Workflow scheduling
- State management
- Task cancellation
- Error handling
- Recovery
- Execution history

Use an explicit state machine.

Suggested states:

CREATED
ANALYZING
BLUEPRINT_PENDING
BLUEPRINT_APPROVED
WORKSPACE_READY
IMPLEMENTATION_PENDING
IMPLEMENTING
VERIFICATION_PENDING
VERIFYING
REVIEW_PENDING
COMPLETED
FAILED
CANCELLED

Invalid state transitions must be rejected.

### C. Blueprint Engine

Generate structured, machine-readable task specifications.

Every blueprint should contain:

- Task ID
- Project ID
- Task objective
- Scope
- Out-of-scope items
- Requirements
- Technical assumptions
- Architecture
- Files expected to change
- Security considerations
- Implementation steps
- Acceptance criteria
- Test plan
- Rollback strategy
- Approval requirements
- Expected deliverables

Use a validated schema.

Reject incomplete or invalid blueprints before implementation.

### D. Agent Adapters

Implement separate adapters for:

1. OpenCode
2. Codex CLI
3. Claude Code CLI

Do not assume that all CLIs support the same arguments, execution modes, JSON formats, or session semantics.

Verify their installed versions and actual command interfaces.

OpenCode performs implementation.

Codex is an optional one-shot Planner.

Claude Code is an optional Reviewer.

### E. Shared Task Workspace

Create an isolated workspace for each task.

Each workspace should contain:

- task.json
- blueprint.json
- execution-state.json
- agent-session.json
- approval-records/
- artifacts/
- verification/
- review/
- logs/

Keep task data separate from the original project.

Prevent one task from accessing another task's workspace unless explicitly authorized.

### F. Approval Service

Implement a standalone approval mechanism.

Separate:

- File Write Approval
- Terminal Command Approval

The user must be able to approve or deny operations independently.

An approval must never be inferred from a previous approval.

### G. Policy Engine

Implement:

- Project allowlists
- Path restrictions
- Excluded paths
- Operation restrictions
- Command policies
- Agent permissions
- Approval validation
- Session expiry
- Task cancellation

Default policy: DENY.

### H. Verification Engine

Implement automated checks appropriate to the target project.

Examples:

- Unit tests
- Integration tests
- Type checking
- Linting
- Static analysis
- Build verification
- Dependency checks
- Security checks
- Artifact validation

Never report a test as passed unless it actually ran and returned a successful result.

## 7. SECURITY ARCHITECTURE — NON-NEGOTIABLE

Security is a core requirement, not an optional feature.

### A. File Write Approval

Before any file creation, modification, replacement, move, or deletion:

1. Identify the task.
2. Identify the agent session.
3. Resolve the canonical absolute path.
4. Verify the path is inside an authorized project.
5. Check excluded paths.
6. Calculate the proposed content hash when applicable.
7. Generate a unique approval request.
8. Display the exact operation to the user.
9. Wait for explicit approval.
10. Execute only the approved operation.
11. Record the result.

Any change to the approved path, operation, or content must invalidate the approval.

Deletion must remain disabled by default.

### B. Terminal Approval

Every terminal command must require separate approval.

Display:

- Exact executable
- Exact arguments
- Working directory
- Environment variables that materially affect execution
- Risk classification
- Expected side effects
- Task ID
- Agent Session ID

Do not approve an entire terminal session as a substitute for command-level approval.

Any command or argument change requires a new approval.

### C. Approval Replay Prevention

Bind every approval to:

- Task ID
- Project ID
- Agent Session ID
- Operation type
- Canonical path or exact command
- Arguments
- Content hash, where applicable
- Expiration timestamp
- Single-use nonce

Reject expired, reused, modified, or mismatched approvals.

### D. Process Isolation

MCP approval gateways alone are not sufficient.

An AI agent may use native filesystem or terminal tools to bypass an approval gateway.

Therefore:

- Investigate OS-level process isolation.
- Restrict the agent process to authorized project paths.
- Restrict child-process access.
- Restrict environment-variable exposure.
- Prevent access to unrelated directories.
- Prevent access to credentials and private keys.
- Verify that the agent cannot bypass approval controls.

Do not claim that SpecWeft is securely sandboxed unless the actual enforcement mechanism has been implemented and tested.

### E. Sandbox and Hyper-V Constraint

The user previously requested a design that does not require enabling Windows Sandbox or Hyper-V.

Preserve that constraint.

Do not enable:

- Windows Sandbox
- Hyper-V
- Virtual Machine Platform
- Windows Hypervisor Platform

Do not change BIOS virtualization settings.

Investigate feasible Windows-native alternatives without enabling these features.

Evaluate the actual security guarantees and limitations of each alternative.

If an enforceable process-isolation boundary cannot be achieved without additional system capabilities, stop before granting agents unrestricted execution and report the limitation.

Never replace real isolation with a misleading security claim.

### F. Dashboard Security

If a local approval dashboard is implemented:

- Bind to loopback only.
- Use authenticated sessions.
- Protect against CSRF.
- Use secure session handling.
- Enforce session expiry.
- Support session revocation.
- Apply rate limits.
- Prevent approval replay.
- Record security events.
- Avoid logging secrets or private file contents.

Never expose the approval dashboard to the public network.

## 8. USAGE-LIMIT POLICY

Follow policies/usage-limits.md.

Mandatory rules:

- OpenCode is the primary implementer.
- Codex Planner runs at most once per task.
- Planner only produces specifications.
- Planner must not implement code.
- Claude Reviewer is optional.
- Reviewer inspects only the relevant Git diff and supporting evidence.
- Reviewer must not scan the entire project by default.
- Do not run Codex and Claude simultaneously by default.
- Do not invoke Planner again for fixes or review remediation within the same task.
- Small tasks should use OpenCode only.
- Medium and complex tasks may use Planner when useful.
- Critical security or data-migration work should receive independent diff review when available.
- If review is skipped, document residual risk.
- When an agent reaches a usage limit, pause or use an already-authorized alternative.
- Never rotate accounts, identities, credentials, or subscriptions to evade usage limits.

## 9. IMPLEMENTATION TECHNOLOGY

Do not select a technology merely because it is familiar.

First inspect the current repository and installed runtime.

Prefer:

- Local-first architecture
- Windows-compatible runtime
- Minimal dependencies
- Type-safe interfaces
- Strict input validation
- Structured logging
- Atomic file operations
- Explicit process lifecycle management
- Deterministic state transitions
- Recoverable task execution
- Testable security boundaries

Avoid unnecessary databases, cloud services, external hosting, paid services, and background servers.

If persistence is required, choose the simplest reliable local solution after architecture analysis.

Do not add a dependency without documenting why it is necessary.

Do not install dependencies until the required installation approval is obtained.

## 10. REQUIRED FUNCTIONAL FEATURES

The MVP must support the following end-to-end operations.

### Task Management

- Create task
- Inspect task
- Update task metadata
- Cancel task
- Recover interrupted task
- View task status
- View execution history

### Blueprint Management

- Generate blueprint
- Validate blueprint
- Approve blueprint
- Reject blueprint
- Store blueprint
- Reuse blueprint during implementation

### Agent Management

- Detect available agents
- Validate agent executables
- Check agent versions
- Start agent sessions
- Monitor agent execution
- Detect process termination
- Handle timeouts
- Cancel agent execution
- Record agent results

### Approval Management

- List pending approvals
- Approve file writes
- Deny file writes
- Approve terminal commands
- Deny terminal commands
- Expire pending approvals
- Cancel pending operations
- Revoke sessions
- View audit history

### Workspace Management

- Create task workspace
- Validate workspace boundaries
- Track generated artifacts
- Track modified files
- Recover incomplete operations
- Clean up only after explicit authorization

### Verification Management

- Execute test commands after approval
- Capture exit codes
- Capture test evidence
- Record failures
- Generate verification reports
- Prevent false-positive success states

### Reporting

Generate a final report containing:

- Task summary
- Blueprint reference
- Agent execution summary
- Modified files
- Approval history
- Test results
- Security findings
- Known limitations
- Remaining risks
- Final status

## 11. BRANDING AND USER EXPERIENCE

Preserve SpecWeft branding.

Design system:

- Deep Navy
- Electric Cyan
- Electric Blue
- Violet Gradient
- High-contrast typography
- Minimal geometric visual language

Existing assets:

assets/branding/specweft-logo.svg
assets/branding/specweft-icon.svg

Tagline:

Plan. Build. Verify. Deliver.

If a dashboard or UI is required:

- Use the existing brand assets.
- Support dark mode.
- Use clear task states.
- Make pending approvals highly visible.
- Distinguish approved, denied, expired, failed, and completed operations.
- Display exact commands and file paths before approval.
- Avoid decorative complexity that reduces usability.

Do not claim a dashboard is implemented until it actually works.

## 12. IMPLEMENTATION ROADMAP

Execute the following phases in order.

### PHASE 0 — BASELINE AUDIT

- Inspect the Windows environment.
- Inspect the complete SpecWeft directory.
- Inspect existing documentation.
- Inspect available agent CLIs.
- Inspect Git status.
- Identify security and architecture gaps.
- Produce a baseline report.

No modifications during this phase.

### PHASE 1 — SHARED INSTRUCTION FRAMEWORK

- Validate AGENTS.md.
- Validate CLAUDE.md.
- Validate Codex instruction compatibility.
- Validate OpenCode instruction loading.
- Verify usage-limit rules.
- Run minimal instruction-loading smoke tests.

Do not repair global CLI configuration without approval.

### PHASE 2 — ARCHITECTURE AND CONTRACTS

- Finalize system architecture.
- Define module boundaries.
- Define state machine.
- Define agent adapter contracts.
- Define blueprint schema.
- Define workspace contract.
- Define approval API contract.
- Define policy schema.
- Define verification contract.

Validate documentation against implementation.

### PHASE 3 — CORE ORCHESTRATOR

Implement:

- Task manager
- Task state machine
- Blueprint validation
- Workspace manager
- Event handling
- Persistence
- Recovery logic

Write unit tests.

### PHASE 4 — AGENT ADAPTERS

Implement and verify:

- OpenCode adapter
- Codex Planner adapter
- Claude Reviewer adapter

Start with OpenCode.

Implement other adapters only when their actual CLI interfaces are verified.

Do not allow optional adapters to block basic OpenCode functionality.

### PHASE 5 — APPROVAL SYSTEM

Implement:

- File Write Approval Broker
- Terminal Approval Broker
- Approval request lifecycle
- Approval binding
- Expiry
- Replay prevention
- Denial handling
- Timeout handling
- Audit records
- Cancellation

Do not permit agent operations to bypass approval.

### PHASE 6 — EXECUTION ISOLATION

Investigate and implement the strongest practical Windows-native process boundary compatible with the user's constraint.

Test:

- Unauthorized path access
- Unauthorized writes
- Child-process escape
- Environment-variable leakage
- Process termination
- Working-directory escape
- Approval bypass attempts

If secure enforcement is not feasible, report the exact limitation and keep unrestricted execution disabled.

### PHASE 7 — USER INTERFACE

Implement the minimum usable OpenCode integration and approval experience.

A standalone local dashboard is allowed only if it materially improves approval management.

Verify all UI operations against the real backend.

### PHASE 8 — VERIFICATION AND SECURITY TESTING

Run:

- Unit tests
- Integration tests
- End-to-end tests
- Windows compatibility tests
- Approval security tests
- Path traversal tests
- Replay tests
- Timeout and denial tests
- Process isolation tests
- Recovery tests
- Dependency checks

Do not use mocked tests as the only evidence of real process isolation.

### PHASE 9 — MVP RELEASE

Prepare:

- README
- Installation instructions
- Configuration reference
- Architecture documentation
- Security documentation
- User guide
- Troubleshooting guide
- Test report
- Release notes
- Known limitations

Verify a clean installation or startup procedure using the actual supported environment.

Do not publish, push, deploy, or release without explicit user approval.

## 13. REQUIRED SECURITY TEST CASES

At minimum, implement tests for:

1. Path traversal outside project root.
2. Symbolic-link or junction escape.
3. Unauthorized file creation.
4. Unauthorized file modification.
5. Unauthorized file deletion.
6. Approval replay.
7. Approval expiration.
8. Approval nonce reuse.
9. Content hash mismatch.
10. Command argument modification.
11. Working-directory mismatch.
12. Agent session mismatch.
13. Concurrent approval race.
14. User denial.
15. Approval timeout.
16. User cancellation.
17. Agent process crash.
18. Child-process termination.
19. Unauthorized environment-variable access.
20. Task workspace cross-access.
21. Agent native-tool approval bypass.
22. Audit log secret leakage.
23. Dashboard unauthorized access.
24. CSRF attempt.
25. Session revocation.

For each test, record:

- Test ID
- Threat
- Preconditions
- Test procedure
- Expected result
- Actual result
- Pass/fail
- Evidence

## 14. GIT AND CHANGE MANAGEMENT

Before implementation:

- Inspect Git status.
- Inspect current branch.
- Inspect uncommitted changes.
- Preserve user modifications.

Never silently discard existing work.

Do not edit the main branch directly.

Prefer an isolated feature branch or worktree.

Before creating a branch or worktree, verify that it does not conflict with existing user work.

Require explicit approval before:

- Commit
- Push
- Merge
- Rebase
- Remote changes
- Destructive Git operations
- Release
- Deployment

Produce focused changes with clear diffs.

## 15. APPROVAL PROTOCOL

You may autonomously perform:

- Read-only inspection
- Architecture analysis
- Documentation analysis
- Static reasoning
- Test planning
- Non-destructive verification of existing functionality

You must request explicit approval before:

- Installing packages
- Upgrading tools
- Modifying global configuration
- Repairing CLI shims or PATH
- Creating or enabling background services
- Changing firewall rules
- Changing Windows security settings
- Enabling Windows features
- Modifying credentials
- Accessing excluded paths
- Performing destructive operations
- Running commands that have unreviewed external side effects

For every approval request, provide:

1. What will happen?
2. Why is it required?
3. Exact files or commands affected.
4. Security implications.
5. Expected result.
6. Rollback plan.

Never treat silence as approval.

Never fabricate approval.

## 16. EXECUTION RULES

Work incrementally.

For each phase:

1. Inspect.
2. Define acceptance criteria.
3. Implement the smallest viable change.
4. Validate the change.
5. Run relevant tests.
6. Inspect the Git diff.
7. Update documentation.
8. Record evidence.
9. Report the phase status.

Do not move to a dependent phase when a blocking requirement has failed.

Fix implementation defects before continuing.

Do not hide failures.

Do not mark incomplete features as completed.

Do not replace real functionality with placeholders or simulated success.

Use actual Windows paths and actual runtime results.

Prefer deterministic tests.

Avoid unnecessary repeated repository scans.

Do not run multiple coding agents concurrently unless explicitly justified and authorized.

## 17. DEFINITION OF DONE

SpecWeft MVP is complete only when all applicable criteria are verified:

- Existing project preserved.
- Shared instructions validated.
- OpenCode integration functional.
- Task lifecycle operational.
- Blueprint generation and validation operational.
- Task workspaces isolated.
- Agent detection operational.
- OpenCode implementation flow operational.
- Optional adapters correctly handled.
- File-write approval operational.
- Terminal approval operational.
- Approval replay prevention operational.
- Denial and timeout handling operational.
- Task cancellation operational.
- Persistence and recovery operational.
- Security tests executed.
- Verification engine operational.
- Real end-to-end workflow completed.
- Documentation updated.
- Known limitations documented.
- Startup and troubleshooting instructions verified.

A feature that exists only in documentation is not complete.

A security feature that has not been enforced and tested is not complete.

A test that has not actually run is not passed.

If OS-level isolation remains unresolved, the product must explicitly remain in restricted mode and must not claim full security readiness.

## 18. FINAL DELIVERABLES

Produce:

1. Working SpecWeft MVP source code.
2. Complete project documentation.
3. Validated configuration examples.
4. Agent adapter implementations.
5. Blueprint schema.
6. Task workspace implementation.
7. Approval system.
8. Security policy engine.
9. Verification engine.
10. Automated test suite.
11. Security test report.
12. Windows startup procedure.
13. Installation guide.
14. Troubleshooting guide.
15. Release readiness report.
16. Known limitations and residual risk register.

Keep generated files inside the authorized SpecWeft project directory unless another destination is explicitly approved.

## 19. FIRST ACTION — START NOW

Start with PHASE 0.

Use the currently running Windows desktop environment.

Inspect the actual project directory:

F:\Development\Tools\SpecWeft

Inspect the current OpenCode Desktop environment and available CLI tools.

Do not assume that previous audit results are still current.

Do not begin implementation before producing the baseline report.

After the baseline audit:

- Identify the highest-priority blockers.
- Present the proposed implementation sequence.
- Identify actions requiring approval.
- Continue with independently safe work.
- Stop at approval gates when necessary.

The objective is a real, functional, tested SpecWeft MVP — not a demonstration, mockup, or documentation-only project.

**Begin with the read-only baseline audit now.**
