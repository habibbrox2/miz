# Task Workspace and Approval Brokers

## Status
Architecture specification only. Not implemented. No account, ACL, service, broker, sandbox, firewall, or process policy is created by this document.

## Goals and trust boundaries
Each task receives a unique workspace and isolated agent process tree. Agents are untrusted, including native tools, shell commands, scripts, MCP-launched processes, dependencies, and descendants. Trusted components are the policy service, approval UI, file promotion broker, and OS enforcement configuration.

The agent must never have direct write permission to protected project roots. It may create and modify candidate files only inside its task workspace. A trusted broker, running outside the agent's restricted security context, is the only component allowed to promote approved changes into protected project roots.

## Workspace layout
- runtime/tasks/<task-id>/input — immutable task inputs and approved read-only snapshots
- runtime/tasks/<task-id>/workspace — agent-writable scratch area
- runtime/tasks/<task-id>/output — candidate artifacts
- runtime/tasks/<task-id>/approvals — broker-managed metadata, not agent-writable
- runtime/tasks/<task-id>/logs — metadata-only events
- runtime/tasks/<task-id>/evidence — test output and verification manifests
- runtime/quarantine — rejected or suspicious artifacts

The runtime root must be outside protected project roots. Each task gets a random, non-reusable identifier and a dedicated directory/ACL boundary. A task cannot enumerate or access another task's private workspace. Inputs are immutable to the agent. Approval metadata and audit logs are writable only by trusted services.

## Workspace lifecycle
1. Validate project allowlist, task identity, policy version, and sensitive-path exclusions.
2. Create the task directory and apply/verify its security descriptor before launching an agent.
3. Stage only explicitly approved inputs; do not copy secrets or ambient credentials.
4. Launch the agent and every descendant inside the same OS-enforced boundary.
5. Collect candidate outputs; stop and verify the process tree before promotion.
6. Validate file manifest, path, bytes, hash, target state, and approval.
7. Promote only the exact approved bytes; record metadata-only evidence.
8. Retain or destroy scratch data according to an explicit retention policy. Cleanup must not silently delete user artifacts.

## File Write Approval Broker
The broker accepts a structured proposal, never an agent-provided arbitrary destination command. Required claims: task ID, project ID, agent session ID, operation, canonical target, candidate handle/reference, SHA-256, expected target state, policy version, authenticated approver, expiry, and single-use nonce.

Before presenting approval, the service resolves the target against the project allowlist and displays the exact path, operation, diff, content hash, prior-state expectation, and risk. On approval, the broker atomically consumes the nonce and independently revalidates identity, policy, ACL, target path, reparse-point state, hash, and expected target state immediately before promotion.

Use handle-based validation and safe atomic replacement where supported. Reject path traversal, device paths, unexpected reparse points, alternate data streams, hard-link ambiguity, and any target outside the allowlist. If safe validation cannot be proven, fail closed. File deletion and directory-wide operations remain disabled by default.

## Terminal Approval Broker
Accept a structured executable identity, exact argument vector, working directory, minimal environment allowlist, requested capabilities, timeout, and resource limits. Do not concatenate untrusted values into a shell command. Display the exact executable, arguments, directory, and risk to the user.

After approval, revalidate the exact claims and consume the one-time nonce. Launch only inside the restricted OS boundary. The process tree inherits the same restrictions. Enforce wall-clock timeout, CPU/memory/process limits, cancellation, and kill-on-job-close where supported. Job Objects are process lifecycle/resource controls, not filesystem or network isolation.

## Approval binding and failure behavior
Bind every decision to user/session, task, project, agent session, operation, exact target or command claims, policy version, content hash/expected target state where applicable, expiry, and a cryptographically random single-use nonce. Any change invalidates approval. Deny, timeout, disconnect, expiry, replay, broker failure, policy change, or uncertain OS isolation cancels the operation. No fallback route may retry a denied operation.

## Isolation and permissions
Use a dedicated low-privilege execution identity or equivalent restricted token with no developer credentials. The agent identity receives write access only to its task scratch directory and explicitly approved temporary locations. Protected project roots must be non-writable by the agent identity. The promotion broker has narrowly scoped write rights. Verify effective ACLs, including inherited ACEs and ownership, before every session; fail closed on ambiguity.

Network egress is denied by default at the OS boundary. Task-specific exceptions must be narrow, expiring, and separately approved. Never treat prompt instructions, MCP mediation, or dashboard controls as OS enforcement.

## Operational requirements
- Loopback-only approval UI by default; strong authentication, CSRF protection, secure cookies, rate limits, session expiry/revocation.
- Agent cannot approve its own operation.
- Audit metadata only: IDs, operation class, target identifier, hashes, decision, timestamps, result, and reason. Never log secrets or full file contents.
- Crash recovery must reconcile pending/consumed approvals without replay.
- Workspace cleanup is a separate lifecycle operation with retention and recovery rules.
- MyDesktopMcpServer remains an entirely separate project and is not a dependency or security boundary.

## Open decisions
- Final Windows isolation primitive (restricted token/ACL, AppContainer, Windows Sandbox, Hyper-V VM, or layered approach).
- Safe atomic promotion implementation and supported filesystem guarantees.
- Whether network access can be safely brokered for any task.
- Retention period and encrypted-at-rest requirements.
- Compatibility of OpenCode, Codex, Claude Code, shells, and MCP subprocesses inside the chosen boundary.
