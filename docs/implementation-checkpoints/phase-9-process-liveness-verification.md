# Phase 9 — Process Liveness and Recovery Verification

Date: 2026-12-13
Project: SpecWeft
Worktree: `F:\Development\Worktrees\SpecWeft-persistent-task-orchestration`
Branch: `feat/persistent-task-orchestration`

## Scope

Verify that an expired project lease cannot be reclaimed while the original worker process remains alive, and that recovery is permitted only after that process exits. Verify that the previous fencing token is rejected after takeover.

## Changes

- Added a real child-process integration test in `tests/integration/core/task-orchestration-cross-process.test.ts`.
- The child process claims Task 1 with a 5-second lease and remains alive after the lease expires.
- A second session attempts to claim the same project. The store refuses takeover and retains the original lock.
- The owner process is terminated. The next session can then claim Task 2; Task 1 is paused because it has no resumable checkpoint.
- A heartbeat using the old owner's token is rejected with `LOCK_OWNERSHIP_MISMATCH`.

## Verification

| Check | Result |
|---|---:|
| Cross-process integration tests | 2/2 passed |
| Live owner / lease expiry / recovery / stale token scenario | Passed |
| Full Vitest suite | 181/181 passed, 21/21 files |
| TypeScript `tsc --noEmit` | Passed; no diagnostics |
| `git diff --check` | Passed |

## OpenCode Desktop E2E — blocked, not claimed as passed

The local OpenCode CLI is version 2.5.1. Its resolved configuration still reads the existing global configuration at `C:\Users\hrhab\.config\opencode\opencode.json`, which contains active MCP entries including the global SpecWeft MCP and third-party MCP servers/plugins.

Attempts to isolate with `OPENCODE_CONFIG_DIR`, a project `opencode.json`, and an `.opencode/opencode.json` did not demonstrate that global MCP entries were excluded from the loaded configuration. The CLI's reported paths remained under the real Windows user profile. WSL is not installed and no WSL distribution is registered.

A short-lived loopback `opencode serve` probe from the disposable project was started and then terminated after its authentication/configuration behavior showed that isolation was not established. No model request was sent, no external MCP tool was invoked intentionally, and no server was left running.

A separate Windows user profile or another genuinely isolated runtime is still required before the real Desktop two-session FIFO, model-switch, restart-recovery, and lock-isolation scenarios can be executed.

## Preservation

- Original SpecWeft working tree was not edited.
- Global OpenCode configuration was not edited.
- MyDesktopMcpServer was not touched.
- No commit, merge, push, PR, tag, or release was performed.
- Disposable test project and logs remain under `F:\Development\Temp\SpecWeft-E2E-20261213`.

\n
