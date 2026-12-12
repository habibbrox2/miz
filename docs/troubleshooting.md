# SpecWeft Troubleshooting Guide

Common issues and how to resolve them.

## Installation

### `corepack enable` fails with EPERM

**Symptom:** `corepack enable` reports `EPERM: operation not permitted` writing to `C:\Program Files\nodejs\`.

**Cause:** Writing shims into the Node.js installation directory requires elevation.

**Fix:** Use pnpm directly without enabling corepack:

```powershell
corepack pnpm@9.12.0 install
```

Or run your terminal as Administrator and then `corepack enable`.

### `pnpm install` fails on `better-sqlite3` / node-gyp

**Symptom:** `node-gyp` cannot find Visual Studio and the native build fails.

**Cause:** `better-sqlite3` requires native compilation, which isn't available on this host.

**Fix:** SpecWeft uses `sql.js` (pure-JS SQLite) instead. Ensure your `package.json` lists `sql.js`, not `better-sqlite3`. If you have a `node_modules` from a failed attempt, delete it and reinstall:

```powershell
Remove-Item -Recurse -Force node_modules
Remove-Item -Force pnpm-lock.yaml
corepack pnpm@9.12.0 install
```

## Running

### `tsc --noEmit` reports "No inputs were found"

**Symptom:** TypeScript finds no files to compile.

**Cause:** The `src/` directory is empty or `rootDir` doesn't include your source.

**Fix:** Confirm `src/` contains `.ts` files and `tsconfig.json` has `"rootDir": "."` and `"include": ["src/**/*", "tests/**/*"]`.

### `vitest run` finds no tests

**Symptom:** Vitest reports 0 test files.

**Cause:** Test files don't match the `include` pattern in `vitest.config.ts`.

**Fix:** Place tests under `tests/` and match `tests/**/*.test.ts`. Confirm `vitest.config.ts` has `include: ["tests/**/*.test.ts"]`.

### MCP server won't start

**Symptom:** `dist/mcp/server.js` fails or OpenCode can't connect.

**Cause:** The server hasn't been built, or the MCP config path is wrong.

**Fix:**
1. Run `pnpm run build` to compile `src/` to `dist/`.
2. Confirm `dist/mcp/server.js` exists.
3. In OpenCode Desktop's MCP settings, point the `specweft` server at the absolute path to `dist/mcp/server.js`.
4. Confirm the server's `cwd` is the SpecWeft project root.

## Tasks

### Task never leaves CREATED

**Symptom:** A task stays in `CREATED` and never progresses.

**Cause:** `transitionTask` rejects invalid transitions (e.g. `CREATED → IMPLEMENTING` skips required states).

**Fix:** Follow the state machine: `CREATED → ANALYZING → BLUEPRINT_PENDING → BLUEPRINT_APPROVED → ...`. Use `getTask` to check the current status, then call `transitionTask` to the next valid state.

### Task cannot be cancelled

**Symptom:** `cancelTask` returns false.

**Cause:** The task is in a terminal state (`COMPLETED`, `FAILED`, `CANCELLED`).

**Fix:** Cancellation is only valid from non-terminal states. Check `getTask(taskId).status`.

## Approvals

### Approval cannot be consumed

**Symptom:** `consumeApproval` returns `{ ok: false }`.

**Common causes:**
- The approval is not in `approved` state (it may be `pending`, `denied`, `expired`, `consumed`, or `cancelled`).
- The nonce doesn't match.
- The approval has expired (`expiresAt` is in the past).
- A bound claim (task ID, project ID, agent session ID, operation, target, or content hash) doesn't match.

**Fix:** Check the approval record via `getApproval(approvalId)` and confirm the decision is `approved`, the nonce matches, and the binding claims match exactly.

### Approval expired before I could use it

**Symptom:** Consume returns "expired".

**Cause:** The approval's `expiresAt` passed. Default TTL is 1 hour.

**Fix:** Create a new approval with an appropriate `ttlMs`, or consume promptly after approval.

## Isolation

### Host-native execution and isolation probe

**Symptom:** The read-only isolation probe reports available Windows isolation features, but SpecWeft still runs commands directly on the host.

**Cause:** The probe is diagnostic only. The active terminal broker uses Node.js host-native process execution and does not start a Windows Sandbox, VM, restricted token, or Job Object runner.

**Fix:** This is intentional. Host-native commands inherit the current user's permissions. Use trusted repositories, agents, skills, and MCP servers. If strong containment is needed, use a separate OS account or an OS-enforced sandbox outside the current mode.

### Agent can write outside its task workspace

**Symptom:** An agent process modifies files outside its task workspace.

**Cause:** Task workspaces and approval brokers are application-level controls, not OS access boundaries. Native agent tools may bypass brokered approval.

**Fix:** Treat host-native mode as trusted local development only. Keep backups, inspect Git diffs, remove untrusted tools, and avoid loading secrets into the agent context. See `docs/architecture/host-native-execution.md`.

## Tests

### Tests fail after pulling changes

**Symptom:** `pnpm test` fails.

**Cause:** Type mismatches or test mocking issues.

**Fix:** Run `pnpm run lint` (tsc --noEmit) first to catch type errors, then `pnpm test`. Ensure `node_modules` is installed (`pnpm install`).

## Still stuck

Check `docs/known-limitations.md` for current MVP limitations, or open an issue with:
- The exact command and error message
- Output of `node --version`, `pnpm --version`, `tsc --noEmit`
- Whether you're using `corepack enable` or `corepack pnpm@...`
