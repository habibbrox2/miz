# MIZ Universal Agent Bridge & Security Review

**Date:** 2026-12-25
**Branch:** `fix/opencode-miz-queue-tool-detection-20261225`
**Review type:** Full source review, TypeScript correction, security regression testing

## Scope reviewed

- Argument validation and normalized tool registry
- MCP integration and broker gateway adapter
- Universal Action Protocol and Level 1/2/3 model adapters
- OpenCode desktop presentation adapter and provider failover
- Policy engine, enterprise tenant policy, RBAC, approval broker and project isolation
- Identity provider/session handling
- Audit logging, telemetry, risk scoring, performance helpers and disaster-recovery metadata

## Security defects corrected

1. Removed the duplicated `PolicyEngineExtended` evaluator that could return `ALLOW` without the base engine's project/agent checks. The base engine now requires an explicit agent permission and gives explicit `DENY` rules precedence.
2. Added default-deny authorization to `MCPIntegration`; schema validity alone cannot invoke a handler. A trusted authorization callback is required.
3. Made schema validation non-authoritative: `approved` remains false; only the approval subsystem can authorize execution.
4. Added recursive JSON-schema type checks, array item checks, undeclared-field rejection, defensive schema copies and file mutation state/hash binding. `file.write` verifies `contentSha256` against `candidateContent`; move/delete require expected pre-change state.
5. Made stateless broker decision processing fail closed. It cannot authenticate approvers or enforce atomic one-time nonce consumption; it therefore never grants execution.
6. Made identity token validation fail closed unless an injected cryptographic verifier validates subject, issuer and expiry. Sessions are bound to a verified subject/provider and disabled/removed providers invalidate sessions. Public provider reads redact client secrets.
7. Backup records cannot become verified without an injected checksum verifier; recovery points require verified records. Replication requires an injected replicator. This module is a metadata registry, not a backup storage engine.
8. Enforced exact tenant isolation, explicit project context, working-directory path boundaries, semantic policy version progression and DENY precedence for conditional rules.
9. Hardened RBAC expiry/assignment validation and project isolation defaults.
10. Replaced text-based protocol success/approval inference with structured, envelope-validated messages. Model-generated success is not execution proof.
11. Added secret redaction to model prompt payloads and prevented implicit model-provider failover without an explicit failover policy.
12. Added bounded/validated audit, telemetry, risk, benchmark and desktop presentation state; the audit logger is explicitly documented as in-memory and not a durable/tamper-evident compliance archive.

## Verification

- `npm run lint` (`tsc --noEmit`): **passed**
- `npm test`: **29 test files, 239 tests passed**
- `git diff --check`: **passed**
- Added dedicated regression coverage for authorization bypass, invalid hashes, malformed protocol messages, schema tampering, tenant isolation, invalid/expired RBAC assignments, token verification, backup verification, provider failover and broker response correlation.

## Operational limitations / integration gates

- `IdentityProvider` intentionally has no built-in OIDC/JWT verifier; production authentication requires a protocol-specific cryptographic verifier to be injected. Until then, authentication is denied.
- `DisasterRecovery` stores metadata only. Real backup bytes, checksum verification and replication require storage/replication adapters.
- `AuditLogger` is an in-memory buffer. It is not sufficient as a durable compliance or tamper-evident audit archive; connect an append-only external sink for production.
- `OpenCodeDesktopIntegration` is presentation state only. It does not create native OpenCode UI actions or authorize operations.
- `MCPIntegration` is deny-by-default and remains non-executable until a trusted broker/ApprovalManager authorization callback is wired in.
- The stateless `PolicyEvaluationBroker.processDecision` intentionally always denies. Use the existing `ApprovalManager` for authenticated, expiring, single-use approvals.
- These modules are not yet wired end-to-end into the production MCP runtime. This commit hardens the module APIs and tests; it does not claim enterprise production certification.

## Release hardening pass (2026-12-25, second pass)

Additional defects found and fixed before merge:

1. `ArgumentValidator` returned shared cache objects. A caller could mutate `valid` or other fields and poison later validations. Cache entries are now stored and returned as defensive copies; unserializable arguments fail closed.
2. `MCPIntegration` passed the same mutable argument and context objects to the authorization gate and the handler. Each now receives an isolated snapshot, preventing approval TOCTOU mutation.
3. `matchesNormalizedType` accepted undeclared fields inside nested schema objects. Nested undeclared fields are now rejected.
4. `AuditLogger` stored targets, reasons and metadata without redaction. Secret patterns and sensitive field names are now redacted on log and on import.
5. `package.json` `files` omitted the new UAB and security modules from the npm tarball. The package now ships all of `dist/src`.
6. `docs/github-pages-deployment.md` contained unresolved merge conflict markers. Resolved.

Second-pass verification on Windows:

- `pnpm lint`: pass
- `pnpm build`: pass
- `pnpm test`: 29 files, 243 tests passed, 0 failed
- `git diff --check`: pass
- `npm pack --dry-run`: 252 files; all new modules included

## Repository hygiene

- Only reviewed source modules, regression tests and this report are included in the new commit.
- Existing roadmap/deliverable markdown files remain untracked and untouched.
- No provider/API credentials, global OpenCode configuration, other MCP servers or other projects were changed.
- No direct push to `main`, PR merge or PR creation is performed.
