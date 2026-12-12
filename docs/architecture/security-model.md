# Security and Approval Model

## Security objective
Provide application-level policy checks, explicit approval workflows, and auditable task handling for trusted local agents. Host-native mode does not prevent native agent tools or child processes from accessing resources available to the current user.

## Core principles
- Default deny and least privilege.
- Explicit project allowlists and sensitive-path exclusions.
- Separate read, write, terminal, network, and Git permissions.
- Human approval is distinct from agent planning, model output, or technical review.
- Host-native mode runs commands as the current user; it does not provide OS-enforced isolation.
- Prompts, MCP gateways, and dashboard approval are workflow controls, not OS security boundaries.
- Task workspaces organize files and evidence but do not prevent native agents from accessing other user-readable paths.

## Operation policy
| Operation | Default |
|---|---|
| Read approved non-sensitive files | Allow by application policy; not OS-contained |
| Read outside approved roots | Deny by application policy only; native tools may bypass |
| Read secrets, credentials, private keys, certificates, or database dumps | Deny by application policy only; keep secrets out of agent context |
| Create/write/edit/move in protected project | Approval workflow when routed through SpecWeft; native tools may bypass |
| Delete in protected project | Disabled in broker workflow; native tools may bypass |
| Terminal command | Exact-command, single-use approval when routed through broker; native tools may bypass |
| Network access | Inherits current user's network access; no host-native egress enforcement |
| Git status/diff | Read-only in the SpecWeft workflow; native tools may bypass |
| Commit/push/merge/remote change | Separate approval when routed through SpecWeft; native tools may bypass |
| Deploy/publish/destructive migration | Deny until explicitly authorized |

## Approval binding
Each approval record must bind:
- Approval ID and cryptographically random single-use nonce.
- Authenticated user/session identity.
- Agent session ID, Task ID, and Project ID.
- Canonical target path or exact executable, argument vector, and working directory.
- Operation type and policy version.
- Proposed content hash and expected pre-change target state for file promotion.
- Creation, expiry, decision, and consumption timestamps.

Any change to path, content, executable, arguments, working directory, target state, or operation invalidates the approval. Denial, timeout, disconnect, expiry, or replay attempt cancels the operation. Approval is consumed atomically before the protected action; retries require a new approval.

## Dashboard controls
- Loopback-only listener by default.
- Strong admin authentication, secure cookies, CSRF protection, rate limiting, session expiry and revocation.
- Distinct Write Approval and Terminal Approval views.
- Exact operation details, target, diff/hash, working directory, and risk shown before approval.
- Deny and timeout are first-class outcomes.
- Metadata-only audit log; never log secrets, credentials, or full file contents.
- Agent processes cannot approve their own operations.

## Host-native execution and residual controls
Native OpenCode/Codex/Claude tools and child processes may bypass an MCP approval gateway. In host-native mode they run with the current user's permissions. The following controls improve reviewability but do not create an OS security boundary:
- Exact executable and argument arrays with shell interpolation disabled.
- Explicit environment allowlists and bounded stdout/stderr capture.
- Command policy validation and single-use approval before brokered execution.
- Timeouts and best-effort process-tree termination.
- Project allowlists and sensitive-path exclusions as application-level guardrails only.
- Backups, Git diffs, and human review before accepting agent changes.
- If strong containment is required, use a separate standard OS account or an OS-enforced sandbox/VM outside this host-native mode.
- Resource, time, and child-process limits; process-tree cleanup on cancellation.

## Threat model
Consider prompt injection from repository files, malicious dependencies, compromised agent output, native tool bypass, child-process escape, path traversal, symlink/junction/reparse-point escapes, hard links, alternate data streams, shell injection, command chaining, approval replay, TOCTOU races, dashboard CSRF, credential inheritance, network exfiltration, and orphaned processes.

## Codex Desktop permission experiment (2026-12-09)
- The UI was set to Ask for approval.
- A narrowly scoped temporary directory and text file were created by a Codex Desktop shell operation.
- The file was independently checked and its expected test content was present.
- No visible pre-write approval prompt was observed during this experiment.
- No additional file, network, or MCP operation was observed in the scoped test.
- This is evidence that the selected UI mode did not visibly gate this particular write. It is not proof that all Codex Desktop writes bypass all internal controls, nor a general statement about every permission configuration.
- SpecWeft must not treat Codex Desktop's permission UI as its security enforcement boundary. Protected writes must be prevented by OS permissions and performed only by the trusted promotion broker after SpecWeft approval.

## Residual risk and implementation status
Host-native execution is implemented as process supervision, not OS-enforced containment. Do not run untrusted agent sessions, repositories, skills, or MCP servers with broad write or terminal permissions. A dashboard or MCP approval flow cannot prevent native agent tools from bypassing the broker.
