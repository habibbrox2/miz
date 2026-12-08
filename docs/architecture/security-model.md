# Security and Approval Model

## Security objective
Prevent an AI agent, compromised repository instruction, or child process from accessing out-of-scope data, modifying protected project files without explicit approval, executing unapproved commands, or changing Git state beyond the granted authority.

## Core principles
- Default deny and least privilege.
- Explicit project allowlists and sensitive-path exclusions.
- Separate read, write, terminal, network, and Git permissions.
- Human approval is distinct from agent planning, model output, or technical review.
- OS-enforced isolation is mandatory; prompts, MCP gateways, and dashboard approval alone are not security boundaries.
- Agent work occurs in an isolated task workspace; changes reach the protected project only through a trusted promotion broker.

## Operation policy
| Operation | Default |
|---|---|
| Read approved non-sensitive files | Allow within isolated project scope |
| Read outside approved roots | Deny |
| Read secrets, credentials, private keys, certificates, or database dumps | Deny |
| Create/write/edit/move in protected project | Separate approval and brokered promotion |
| Delete in protected project | Disabled; separate future policy required |
| Terminal command | Separate exact-command approval within restricted boundary |
| Network access | Deny unless task-specific allowlist exists |
| Git status/diff | Read-only |
| Commit/push/merge/remote change | Separate explicit approval |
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

## OS-level enforcement
Native OpenCode/Codex/Claude tools and child processes may bypass an MCP approval gateway. All agent processes must therefore run inside a restricted OS boundary with:
- A dedicated low-privilege identity or equivalent restricted token.
- Filesystem ACLs that grant write access only to task scratch space, not protected project roots.
- Explicit read allowlists and sensitive-path exclusions.
- A trusted promotion broker running outside the agent security context; only it may write approved changes to protected roots.
- Restricted process creation, controlled executable policy, and argument-array process launch.
- Network disabled by default or constrained by task-specific egress allowlists.
- Windows Job Object limits for process-tree lifecycle, memory/CPU limits, and kill-on-cancel; Job Objects are not filesystem/network isolation by themselves.
- Stronger isolation using Windows Sandbox, Hyper-V VM, or another supported OS sandbox where host filesystem protections cannot be proven.
- Symlink, junction, reparse-point, hard-link, path traversal, alternate data stream, and TOCTOU defenses.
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
This document is a design requirement, not implemented enforcement. Until the OS isolation, broker, and end-to-end security tests exist, do not run untrusted agent sessions with broad write or terminal permissions. A dashboard or MCP approval flow without OS-enforced restrictions is insufficient.
