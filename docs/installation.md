# MIZ Installation Guide

**MIZ — AI Development Blueprint & Orchestration System**
**Plan. Build. Verify. Deliver.**

This guide covers installing and starting MIZ on a Windows x64 workstation.

## System requirements

- Windows 10 or 11, 64-bit
- Node.js 18+ (24.x recommended)
- npm 9+ or pnpm 8+
- Git 2.x
- Approximately 500 MB free disk space (plus runtime task workspaces)

## Supported runtime

| Component | Version used in development |
|---|---|
| Node.js | 24.22.1 |
| npm | 11.19.1 |
| pnpm | 9.12.0 (via corepack) |
| TypeScript | 5.9.3 |

## Installation steps

### 1. Clone or copy the repository

MIZ is a local-first application. Copy the project directory to your workstation:

```
xcopy /E /I "F:\Development\Tools\MIZ" "C:\Path\To\MIZ"
```

### 2. Install dependencies

MIZ uses pnpm via corepack (no global pnpm install required):

```powershell
# Enable corepack (one-time, may require elevation)
corepack enable

# Install dependencies
pnpm install
```

If `corepack enable` is blocked by permissions (Program Files is read-only for your user), use pnpm directly without enabling:

```powershell
corepack pnpm@9.12.0 install
```

### 3. Verify the installation

```powershell
# Type-check
pnpm run lint

# Run the test suite
pnpm test
```

All tests should pass and `tsc --noEmit` should exit 0.

### 4. Build

```powershell
pnpm run build
```

This compiles `src/` to `dist/` via `tsc`.

### 5. Start the orchestrator

```powershell
pnpm run dev
```

This runs `tsx src/core/orchestrator.ts` — the composition root. It initializes the SQLite persistence layer and task manager.

## Optional: OpenCode Desktop MCP integration

MIZ exposes an MCP server so you can manage tasks through OpenCode Desktop.

### Build the MCP server

```powershell
pnpm run build
```

### Configure OpenCode Desktop

Add a local stdio MCP server entry pointing at the built server:

```json
{
  "mcpServers": {
    "miz": {
      "command": "node",
      "args": ["C:\\Path\\To\\MIZ\\dist\\mcp\\server.js"],
      "cwd": "C:\\Path\\To\\MIZ"
    }
  }
}
```

The exposed tools are:

- `miz.create_task`
- `miz.get_task`
- `miz.list_tasks`
- `miz.cancel_task`
- `miz.list_approvals`
- `miz.decide_approval`
- `miz.probe_isolation`
- `miz.git.status` (read-only)
- `miz.git.diff` (read-only)
- `miz.git.log` (read-only)
- `miz.git.branch` (read-only)
- `miz.git.request_commit` (approval-gated)
- `miz.git.request_push` (approval-gated)
- `miz.git.request_merge` (approval-gated)
- `miz.git.execute` (approval-gated; consumes nonce)

## Optional: Local approval dashboard

Start the loopback-only dashboard server:

```powershell
node dist/src/dashboard/server.js
```

The server prints the assigned port (e.g. `http://127.0.0.1:51585`). Open that URL in your browser, sign in, and manage pending file-write, terminal, and Git approvals.

The dashboard binds to `127.0.0.1` only and is never exposed to the public network.

## Runtime directories

MIZ creates runtime artifacts under `runtime/` (relative to the project root):

- `runtime/tasks/<task-id>/` — per-task workspaces (input, workspace, output, approvals, logs, evidence, review)
- `runtime/quarantine/` — rejected or suspicious artifacts

These are git-ignored and local-only.

## What is NOT installed by MIZ

Per the MIZ security model (§15 and `policies/usage-limits.md`):

- MIZ does **not** install, upgrade, or repair OpenCode, Codex CLI, or Claude Code CLI.
- MIZ does **not** modify global CLI configuration, PATH, or the Codex shim.
- MIZ does **not** enable Windows Sandbox, Hyper-V, Virtual Machine Platform, or Windows Hypervisor Platform.
- MIZ does **not** create accounts, change ACLs, or modify firewall rules.

Install those tools separately using their official vendor channels if you want to use the optional Codex Planner or Claude Reviewer adapters.

## Uninstall

MIZ is a directory copy. To uninstall, delete the project directory. Optionally delete `runtime/` to remove task workspaces.

## Support

See `docs/troubleshooting.md` for common issues, and `docs/known-limitations.md` for current MVP limitations.
