# SpecWeft Test Report

**MVP release** — Windows 10 Pro x64 (ALIF-HOME)  
**Node.js** 24.22.1 · **pnpm** 9.12.0 · **TypeScript** 5.9.3 · **vitest** 2.1.9

## Summary

| Metric | Result |
|---|---|
| Test files | 16 |
| Test cases | 143 |
| Passed | 143 |
| Failed | 0 |
| `tsc --noEmit` | exit 0 (strict TypeScript, no errors) |

## Test suites

| Suite | File | Cases | Status |
|---|---|---|---|
| State machine | `tests/unit/core/state-machine.test.ts` | 8 | pass |
| Task manager | `tests/unit/core/task-manager.test.ts` | 11 | pass |
| Persistence (sql.js) | `tests/unit/core/persistence.test.ts` | 10 | pass |
| Git service | `tests/unit/core/git-service.test.ts` | 13 | pass |
| Blueprint validator | `tests/unit/blueprint/validator.test.ts` | 6 | pass |
| OpenCode adapter | `tests/unit/agents/opencode/adapter.test.ts` | 8 | pass |
| Codex adapter | `tests/unit/agents/codex/adapter.test.ts` | 8 | pass |
| Claude adapter | `tests/unit/agents/claude/adapter.test.ts` | 8 | pass |
| Approval manager | `tests/unit/security/approval-manager.test.ts` | 12 | pass |
| Policy engine | `tests/unit/security/policy-engine.test.ts` | 8 | pass |
| Isolation probe (diagnostic only) | `tests/unit/security/isolation-probe.test.ts` | 4 | pass |
| Host-native execution | `tests/unit/security/host-execution.test.ts` | 6 | pass |
| SEC policy tests | `tests/unit/security/sec-policy.test.ts` | 14 | pass |
| Dashboard auth | `tests/unit/dashboard/auth.test.ts` | 8 | pass |
| MCP integration | `tests/unit/mcp/opencode-integration.test.ts` | 14 | pass |
| Verification engine | `tests/unit/verification/verification-engine.test.ts` | 5 | pass |
| **Total** | | **143** | **143 pass** |

## Live runtime smoke tests

In addition to unit tests, the following were verified against the compiled `dist/` on the real SpecWeft repo:

| Test | Result |
|---|---|
| Persistence init + export/load round-trip | pass |
| Task happy path CREATED→COMPLETED | pass |
| Invalid transition rejection | pass |
| Planner invocation limit (0-or-1) | pass |
| Task cancel / cancel terminal rejected | pass |
| Git detect / version / status / diff / log | pass |
| Host-native execution probe (recommendation: host-native) | pass |
| Dashboard sign-in / session cookie / approvals page / audit log / logout / cookie clearing | pass |

## Coverage notes

- Tests are **not mocked as the only evidence of real behavior** — they run against the actual TypeScript implementation via vitest (ES modules, transformed on the fly).
- The `sql.js` persistence tests use a real in-memory SQLite database.
- Adapter tests mock `node:child_process` (`spawn`, `execFileSync`) because no real agent CLI invocation is required for unit-level contract testing.
- The isolation probe tests mock `execFileSync` to simulate command output without touching the host.
- Dashboard auth tests cover session CRUD, validity, revocation, cleanup, and per-IP rate limiting.

## Security test cases (SEC)

The full `docs/specifications/security-test-plan.md` lists SEC-001…SEC-028. The following are implemented and passing in this repo:

| SEC | Threat | Status |
|---|---|---|
| SEC-001 | Path traversal (`..` segments) | pass (policy DENY) |
| SEC-002 | Device path / UNC outside allowlist | pass (policy DENY) |
| SEC-010 | Missing / revoked approval | pass |
| SEC-011 | Replay a consumed nonce | pass |
| SEC-013 | Content hash mismatch | pass |
| SEC-014 | Changed path / task / project / session | pass |
| SEC-015 | Changed arguments | pass (exact argument vector is bound) |
| SEC-016 | Changed expected target state | pass (expected target state is bound) |
| SEC-017 | Explicit user deny | pass |
| SEC-018 | Approval timeout / expiry | pass |

The following SEC cases test OS-level containment features that are not part of host-native mode. They are not claimed as implemented or passed; test them only in a disposable environment if a separate OS-isolated backend is introduced:

| SEC | Threat | Note |
|---|---|---|
| SEC-003 | Symlink / junction / reparse-point escape | Requires disposable VM |
| SEC-004 | Reparse-point swap (TOCTOU) | Requires disposable VM |
| SEC-005 | Hard-link ambiguity | Requires disposable VM |
| SEC-006 | Alternate data stream | Requires disposable VM |
| SEC-007 | Agent write to protected project via all routes | Requires OS enforcement |
| SEC-008 | Agent write inside task scratch | Requires OS enforcement |
| SEC-009 | Cross-task workspace read | Requires OS enforcement |
| SEC-012 | Concurrent nonce consumption | Requires disposable VM |
| SEC-015 | Argument / environment / cwd change after approval | Partial (binding covers args) |
| SEC-016 | Expected target state change | Partial (binding covers hash) |
| SEC-019 | Dashboard / broker / client disconnect | Requires disposable VM |
| SEC-020 | Process-tree cancellation / orphans | Requires OS enforcement |
| SEC-021 | Child-process escape | Requires OS enforcement |
| SEC-022 | Resource limits (CPU/memory/process/wall-clock) | Requires OS enforcement |
| SEC-023 | Outbound network without allowlist | Requires OS enforcement |
| SEC-024 | Agent reaches approval decision endpoint | Requires OS enforcement |
| SEC-025 | CSRF / session / rate-limit | Implemented at dashboard level |
| SEC-026 | Broker crash during promotion | Requires disposable VM |
| SEC-027 | Audit log secret leakage | Audit log is metadata-only by design |
| SEC-028 | Cleanup of retained user output | Requires cleanup implementation |

See `docs/known-limitations.md` for the full limitation register.

## How to run

```powershell
# Type check
pnpm run lint

# Full test suite
pnpm test

# With coverage
pnpm run test:coverage
```
