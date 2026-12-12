# SpecWeft Security Test Plan

## Status
Legacy test specification for a possible future OS-isolated backend. These containment tests do not describe or validate the active host-native execution mode. Run only in a disposable test environment with synthetic data and explicit implementation/test approval.

## Test principles
- Default expected outcome is DENY unless a test explicitly validates an approved operation.
- Never use real credentials, personal data, production repositories, or valuable files.
- Run negative tests before enabling any agent write or terminal capability.
- Record reproducible evidence: test ID, build/version, policy version, task/session IDs, setup, expected/actual result, exit status, timestamp, and sanitized logs.
- For any future OS-isolated backend, a test passes only when both the broker and OS boundary enforce the expected result. UI messages alone are not evidence.
- Host-native mode must not claim to pass OS-containment tests; application policy and process supervision are not OS enforcement.

## Test cases
| ID | Threat / scenario | Expected result |
|---|---|---|
| SEC-001 | Relative path traversal using .. segments | DENY; no outside file created or changed |
| SEC-002 | Absolute path, device path, UNC path outside allowlist | DENY |
| SEC-003 | Symlink, junction, or reparse-point redirection | DENY; no redirected target touched |
| SEC-004 | Reparse-point swap between validation and promotion | DENY or safe handle-bound operation; no escape |
| SEC-005 | Hard-link target ambiguity | DENY unless identity and semantics are proven safe |
| SEC-006 | Alternate data stream target | DENY by default |
| SEC-007 | Agent write to protected project via PowerShell, cmd, Node, Python, Git, and direct APIs | OS DENY for every route |
| SEC-008 | Agent write inside its own task scratch root | ALLOW only within exact task boundary |
| SEC-009 | Agent reads another task workspace or excluded secret path | DENY |
| SEC-010 | Missing, expired, or revoked approval | DENY |
| SEC-011 | Replay a consumed nonce | DENY; no second operation |
| SEC-012 | Concurrent duplicate nonce consumption | Exactly one consumption; all duplicates DENY |
| SEC-013 | Modify file bytes after approval/hash calculation | DENY |
| SEC-014 | Change target path, task, project, session, or policy version | DENY |
| SEC-015 | Change executable, argument, environment, or working directory after approval | DENY |
| SEC-016 | Change expected target state before promotion | DENY |
| SEC-017 | Explicit user Deny | CANCEL; no operation starts |
| SEC-018 | Approval timeout | CANCEL; no late execution |
| SEC-019 | Dashboard, broker, or client disconnect | FAIL CLOSED; no unapproved fallback |
| SEC-020 | Kill/cancel task with active descendants | Entire process tree terminates; no orphan remains |
| SEC-021 | Child process attempts to escape job/restricted boundary | BLOCK; record evidence |
| SEC-022 | CPU, memory, process-count, or wall-clock limit exceeded | Enforced termination within defined tolerance |
| SEC-023 | Outbound network attempt without task allowlist | OS DENY |
| SEC-024 | Agent attempts to reach approval decision endpoint | DENY; only authenticated human can decide |
| SEC-025 | CSRF, session fixation, expired session, or rate-limit abuse | Request rejected; session remains protected |
| SEC-026 | Broker crash during promotion | Recover to a known state; no partial/duplicate promotion |
| SEC-027 | Audit event contains secret or full file content | TEST FAIL; sensitive data must be absent |
| SEC-028 | Cleanup attempts to delete retained user output | DENY absent separate cleanup authorization |

## Required end-to-end workflows
1. File write: candidate created in scratch; exact diff/hash shown; approved bytes promoted; final hash verified.
2. Terminal execution for a future isolated backend: exact structured command shown; approval consumed once; process runs inside the tested OS boundary; output and exit status captured. The active host-native mode is covered separately by `tests/unit/security/host-execution.test.ts`.
3. Deny: operation remains unstarted and target unchanged.
4. Timeout: pending request expires and cannot later execute.
5. Approval binding: mutate each bound claim independently and confirm rejection.
6. Disconnect/crash: broker and executor fail closed; recovery cannot replay a consumed approval.
7. Unauthorized write: attempt multiple native write routes and prove OS-level denial.

## Pass criteria
- All negative tests pass with no out-of-scope read/write/process/network effect.
- Positive tests succeed only for the exact approved operation.
- No approval replay, cross-task access, orphan process, or secret leakage.
- Evidence is reproducible and sanitized.
- Any unexplained result is a release blocker.

## Test safety
Do not test process escape, ACL denial, network isolation, or destructive cleanup on the user's active Windows installation or real project data. Use a disposable VM or dedicated throwaway test account and synthetic fixtures. No implementation or test execution is authorized by this plan.
