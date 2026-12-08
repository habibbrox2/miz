# SpecWeft Known Limitations & Residual Risk Register

**MVP release** — Windows 10 Pro x64 (ALIF-HOME)

This document records what SpecWeft does **not** yet do, and the residual risks that remain. Per the master instruction §17 (§937): *"If OS-level isolation remains unresolved, the product must explicitly remain in restricted mode and must not claim full security readiness."*

## 1. No OS-level execution boundary (primary limitation)

SpecWeft has **no implemented OS-level sandbox or restricted process boundary**. Agents (OpenCode, and optionally Codex/Claude) run with the **full privileges of the interactive user**. The approval brokers and policy engine are software controls that can be bypassed by an agent using native filesystem or terminal tools directly.

- `docs/architecture/windows-execution-boundary.md` documents the design (restricted token + NTFS ACL + Job Object + trusted promotion broker) but it is **not implemented**.
- `src/security/isolation-probe.ts` provides a **read-only** capability probe to determine what isolation is achievable on the host, without changing anything.
- The probe on ALIF-HOME recommends `job-object-only` or `restricted-token-acl` depending on admin rights and `icacls` availability — neither is implemented.

**Risk:** An agent or compromised instruction can read, write, or delete any file the user can access, run any command, and exfiltrate data, without SpecWeft being able to prevent it.

**Mitigation:** Do not run untrusted agent sessions with write or terminal access on this host until OS isolation is implemented and tested. Use SpecWeft in **read-only / planning-only mode** until then.

## 2. No separate approval dashboard UI

The approval brokers (`src/security/file-approval-broker.ts`, `src/security/terminal-approval-broker.ts`) and the MCP surface (`src/mcp/`) exist, but there is **no authenticated local approval dashboard**. Approval decisions are made through the MCP tool `specweft.decide_approval` or directly in code.

**Risk:** Approvals lack the authenticated-session, CSRF, rate-limit, and audit protections described in `docs/architecture/security-model.md` §7.F.

**Mitigation:** Treat all approval decisions as high-sensitivity; verify the exact operation before deciding.

## 3. Optional adapters (Codex / Claude) not implemented

Only the **OpenCode adapter** (`src/agents/opencode/adapter.ts`) is implemented. The Codex Planner and Claude Reviewer adapters are not implemented.

**Risk:** None direct — but the optional planner/reviewer workflow described in `docs/architecture/agent-model.md` cannot be automated through SpecWeft yet.

**Mitigation:** Use OpenCode as the sole implementer (small-task policy). Manually invoke Codex/Claude outside SpecWeft if needed, following `policies/usage-limits.md`.

## 4. No Git integration

SpecWeft is **not a Git repository** at time of initial MVP (one was created during setup). There is no worktree lifecycle, no diff capture, no commit/push/merge integration.

**Risk:** The diff-based review workflow (`docs/agent-compatibility.md`, `docs/workflows/task-lifecycle.md`) cannot be performed through SpecWeft.

**Mitigation:** Manage Git manually outside SpecWeft.

## 5. Persistence is in-memory SQLite

`sql.js` holds task/approval metadata in memory. `persistence.export()` can serialize to a file, but there is no automatic durable storage, encryption-at-rest, or backup.

**Risk:** Task and approval metadata is lost if the process exits without exporting.

**Mitigation:** Export metadata (`persistence.export()`) after significant operations if durability is needed.

## 6. No secrets management

SpecWeft does not handle credentials, tokens, or private keys. The audit log is metadata-only (no secrets, no full file contents) by design, but there is no secret store.

**Risk:** Users must not pass secrets through task descriptions, blueprints, or approval purposes.

**Mitigation:** Keep secrets out of SpecWeft metadata entirely.

## 7. Single workstation, single user

SpecWeft targets one Windows x64 workstation, local-only. No multi-user, remote access, or cloud coordination.

**Risk:** None beyond the single-user trust boundary.

## 8. Resource limits not enforced

CPU, memory, process-count, and wall-clock limits are defined in `CommandPolicy` but **not enforced** at the OS level (no Job Object implementation).

**Risk:** A runaway agent process can consume host resources.

**Mitigation:** Monitor agent sessions externally; cancel tasks through the MCP surface to stop the orchestrator's tracked work (agent process termination depends on OS enforcement).

## Residual risk register

| Risk | Severity | Likelihood | Mitigation status |
|---|---|---|---|
| Agent bypasses approval via native file/terminal tools | Critical | High | Not mitigated — requires OS isolation |
| Approval decisions lack authentication / CSRF / rate limits | High | Medium | Not mitigated — no dashboard |
| Metadata loss on process exit | Medium | Low | Partial — `persistence.export()` available |
| Resource exhaustion by agent | Medium | Medium | Not mitigated — no Job Object |
| Secrets accidentally logged | Low | Low | Mitigated — audit log is metadata-only |

## Release readiness

Per the master instruction §17 (§937): **SpecWeft MVP must explicitly remain in restricted mode** until OS-level isolation is implemented and tested. This release provides the full contract layer (state machine, blueprint schema, policy engine, approval brokers, verification engine, MCP integration) and 92 passing unit tests, but **does not provide a security boundary**.

Do not run untrusted agents with write or terminal access through SpecWeft until the limitations above are resolved.
