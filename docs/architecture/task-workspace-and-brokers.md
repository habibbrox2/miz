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

The runtime root should be outside protected project roots. Each task gets a random, non-reusable identifier and a dedicated directory for organization and retention. In host-native mode, directory separation is not an OS-enforced ACL boundary; processes running as the current user may access other user-readable paths. Inputs and approval metadata are logically separated by the application.

## Workspace lifecycle
1. Validate project allowlist, task identity, policy version, and sensitive-path exclusions.
2. Create the task directory and record its ownership/metadata before launching an agent; do not claim that this prevents host-native access outside the directory.
3. Stage only explicitly approved inputs; do not copy secrets or ambient credentials.
4. Launch the agent as a host-native child process under the current user's permissions; no separate sandbox is started.
5. Collect candidate outputs and verify process completion before promotion.
6. Validate file manifest, path, bytes, hash, target state, and approval.
7. Promote only the exact approved bytes; record metadata-only evidence.
8. Retain or destroy scratch data according to an explicit retention policy. Cleanup must not silently delete user artifacts.

## File Write Approval Broker
The broker accepts a structured proposal, never an agent-provided arbitrary destination command. Required claims: task ID, project ID, agent session ID, operation, canonical target, candidate handle/reference, SHA-256, expected target state, policy version, authenticated approver, expiry, and single-use nonce.

Before presenting approval, the service resolves the target against the project allowlist and displays the exact path, operation, diff, content hash, prior-state expectation, and risk. On approval, the broker atomically consumes the nonce and independently revalidates identity, application policy, target path, reparse-point state, hash, and expected target state immediately before promotion. These checks do not prevent native agent tools from writing outside the broker.

Use handle-based validation and safe atomic replacement where supported. Reject path traversal, device paths, unexpected reparse points, alternate data streams, hard-link ambiguity, and any target outside the allowlist. If safe validation cannot be proven, fail closed within the broker. File deletion and directory-wide operations remain disabled in the broker workflow by default.

## Terminal Approval Broker
Accept a structured executable identity, exact argument vector, working directory, minimal environment allowlist, and timeout. Do not concatenate untrusted values into a shell command. Display the exact executable, arguments, directory, and risk to the user.

After approval, revalidate the exact claims and consume the one-time nonce. Launch directly on the host using Node.js spawn with shell disabled, a minimal environment allowlist, bounded output, and a wall-clock timeout. On Windows, request process-tree termination with taskkill /T /F. The child inherits the current user's permissions; this is process supervision, not a sandbox or OS security boundary. CPU/memory/process limits are not enforced by this runner.

## Approval binding and failure behavior
Bind every brokered decision to user/session, task, project, agent session, operation, exact target or command claims, policy version, content hash/expected target state where applicable, expiry, and a cryptographically random single-use nonce. Any change invalidates approval. Deny, timeout, disconnect, expiry, replay, broker failure, or policy change cancels the brokered operation. This does not prevent native agent tools from using a different execution route.

## Host-native execution and permissions
No separate execution identity or OS sandbox is created. Agent and command processes run under the current user's account and inherit that account's filesystem and network permissions. Task workspaces are organizational scratch areas, not enforced access boundaries. Project allowlists, approval workflows, environment filtering, and command policies are application-level guardrails; native agent tools may bypass them. Use trusted repositories and tools, keep secrets out of the agent context, and maintain recoverable backups. For untrusted workloads, use a separate OS account or real OS isolation outside this mode.

## Operational requirements
- Loopback-only approval UI by default; strong authentication, CSRF protection, secure cookies, rate limits, session expiry/revocation.
- Agent cannot approve its own operation.
- Audit metadata only: IDs, operation class, target identifier, hashes, decision, timestamps, result, and reason. Never log secrets or full file contents.
- Crash recovery must reconcile pending/consumed approvals without replay.
- Workspace cleanup is a separate lifecycle operation with retention and recovery rules.
- MyDesktopMcpServer remains an entirely separate project and is not a dependency or security boundary.

## Open decisions
- Whether to add an optional, separately configured OS-isolated execution backend in a future release.
- Safe atomic promotion implementation and supported filesystem guarantees.
- Whether network access can be safely brokered for any task.
- Retention period and encrypted-at-rest requirements.
- Compatibility of OpenCode, Codex, Claude Code, shells, and MCP subprocesses with any future isolated backend.
