# MIZ Known Limitations & Residual Risk Register

**Host-native MVP** — Windows 10 Pro x64 (ALIF-HOME)

This document records the limitations and residual risks of the selected host-native execution mode.

## 1. Host-native execution is not a sandbox (primary limitation)

MIZ deliberately does not create or require Windows Sandbox, Hyper-V, a VM, a restricted token, AppContainer, a dedicated execution account, or a Job Object runner for its active terminal command path.

OpenCode, Codex, Claude, and brokered child processes run under the current user's OS identity and inherit that user's filesystem, process, and network permissions. Task workspaces are organizational scratch directories, not enforced access boundaries.

The terminal approval broker adds application-level policy checks and single-use human approval for commands that are routed through it. Native agent terminal/file tools, MCP servers, scripts, and other child processes may operate outside that broker.

**Risk:** A trusted or compromised agent may read, modify, or delete any resource available to the current user, execute arbitrary commands, access the network, or expose secrets present in the agent context.

**Mitigations:**
- Use host-native mode only with trusted agents, repositories, dependencies, skills, and MCP servers.
- Do not run OpenCode, Codex, Claude, or MIZ as Administrator unless a task genuinely requires elevation.
- Keep API keys, passwords, private keys, database dumps, and unrelated personal files out of agent context.
- Maintain recoverable backups and Git checkpoints; inspect diffs before accepting changes.
- For untrusted workloads or strong containment, use a separate standard OS account with reviewed permissions or a real OS-enforced sandbox/VM outside this mode.

## 2. Broker approval does not mediate every agent operation

The terminal and file approval brokers apply only to operations that explicitly use those services. Native tools inside coding agents may write files or run commands without invoking MIZ.

**Risk:** A user may incorrectly assume that an approval dashboard or MCP tool gates every native agent action.

**Mitigation:** Treat approval as a workflow safeguard, not a security guarantee. Use the agent's own permission controls as an additional layer, but do not treat them as OS enforcement.

## 3. No separate authenticated approval dashboard

The approval brokers and MCP surface exist, but the current release does not provide a complete standalone authenticated approval dashboard for every operation.

**Risk:** Approval decisions may lack the authentication, CSRF, rate-limit, and session protections described in the target architecture.

**Mitigation:** Treat approval decisions as high-sensitivity and verify the exact operation, command, arguments, path, and risk before approving.

## 4. Optional planner/reviewer workflow limitations

OpenCode is the primary implementation agent. Codex is intended as a one-shot planner and Claude as an optional diff-only reviewer; their use and role enforcement depend on the configured adapters and workflow.

**Risk:** The optional planner/reviewer workflow may not be fully automated or enforced in every integration.

**Mitigation:** Verify each adapter's interface and keep optional planner/reviewer tasks narrowly scoped.

## 5. Git workflow and protected writes

Git operations and file-write approval workflows provide application-level validation. They do not prevent a native agent tool from changing the working tree directly.

**Risk:** Unreviewed changes may be made outside the approval broker.

**Mitigation:** Use Git status/diff frequently, keep backups, and review the complete diff before commit, push, merge, or deployment.

## 6. Persistence is in-memory SQLite

`sql.js` holds task/approval metadata in memory. `persistence.export()` can serialize it, but automatic durable storage, encryption-at-rest, and backup are not fully implemented.

**Risk:** Task and approval metadata may be lost if the process exits without exporting.

**Mitigation:** Export metadata after significant operations when durability is needed.

## 7. No secrets management

MIZ does not provide a dedicated credential vault. The audit log is metadata-only by design, but task descriptions, blueprints, process environments, and agent context can still contain sensitive values if supplied by the user.

**Risk:** Secrets may be exposed to agents, subprocesses, logs, or external model providers.

**Mitigation:** Keep secrets out of task metadata and prompts. Use vendor credential stores and environment allowlists where possible.

## 8. Resource limits are best-effort

The host-native command runner enforces a wall-clock timeout, bounds captured stdout/stderr, and requests process-tree termination on Windows using `taskkill /T /F`. It does not enforce CPU, memory, or child-process count limits at the OS level.

**Risk:** A runaway or detached child process may consume host resources or outlive the direct process.

**Mitigation:** Monitor processes externally and cancel tasks when needed. Do not treat the timeout as a hard OS resource quota.

## Residual risk register

| Risk | Severity | Likelihood | Mitigation status |
|---|---|---|---|
| Agent accesses user-readable files or uses native tools to bypass approval | Critical | High | Accepted in host-native mode; trust and review controls only |
| Network access or secret exposure by an agent | High | Medium | User-context permissions; keep secrets out of agent context |
| Approval decisions lack complete dashboard authentication / CSRF / rate limits | High | Medium | Not fully mitigated |
| Metadata loss on process exit | Medium | Low | Partial — `persistence.export()` available |
| Resource exhaustion by runaway child process | Medium | Medium | Partial — timeout/output cap and best-effort tree termination |
| Secrets accidentally logged | Low | Low | Audit log is metadata-only; external process logs still require review |

## 9. Universal Agent Bridge and enterprise module adapters

The production MCP runtime (`src/mcp/uab-runtime.ts`) now wires the UAB and enterprise modules around every MCP tool call and brokered tool invocation:

- `IdentityProvider` uses the HS256 JWT verifier adapter (`MIZ_IDENTITY_TOKEN_SECRET`, `MIZ_IDENTITY_ISSUER`, `MIZ_IDENTITY_PROVIDER_ID`, optional `MIZ_IDENTITY_CLIENT_ID`). Set `MIZ_REQUIRE_IDENTITY_TOKEN=1` to require a verified token for every call; without it, local stdio calls use the `local-user` principal. A different OIDC/JWKS verifier can be injected instead.
- `AuditLogger` writes JSON Lines to `${stateDir}/audit/audit.jsonl` (or `MIZ_AUDIT_LOG_PATH`) with fsync. If the durable write fails, the tool call is denied before dispatch. This append-only file is not a tamper-evident compliance archive; ship it to an external append-only store when compliance requires that property.
- `MCPIntegration` uses an `ApprovalManager`-backed authorization gate. Brokered tools require an approved, single-use approval bound to the exact call; the gate atomically consumes it before the handler runs.
- RBAC controls per-tool permissions, `PolicyIsolation` checks configured project scopes, and `EnterprisePolicyEngine` checks mapped git operations when a tenant context is supplied.
- `DisasterRecovery` still stores metadata only. Backup bytes, checksum verification, and replication require injected storage and replication adapters.
- The stateless `PolicyEvaluationBroker.processDecision` always denies by design. Use `ApprovalManager` for authenticated, expiring, single-use approvals.
- `OpenCodeDesktopIntegration` is presentation state only and cannot approve or execute operations.

**Risk:** The default local stdio principal receives the admin role, and enterprise policy checks apply only to mapped operations with a tenant context. A deployment that needs strict per-caller control must require identity tokens and configure RBAC assignments, tenant policy, and project isolation.

**Mitigation:** Require identity tokens in shared environments, configure RBAC and policy scopes for all projects, ship audit logs to an append-only store, and keep the native host execution limitation in mind.

## Release readiness

MIZ host-native mode is suitable for trusted local development workflows only. It is **not security-ready for untrusted agents or repositories** and must never claim to provide sandboxing or OS-enforced isolation. A separate OS account or real OS isolation technology is required when strong containment is a requirement.
