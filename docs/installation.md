# SpecWeft Installation Guide

**SpecWeft — AI Development Blueprint & Orchestration System**  
**Plan. Build. Verify. Deliver.**

This guide covers installing and starting SpecWeft on a Windows x64 workstation.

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

SpecWeft is a local-first application. Copy the project directory to your workstation:

```
xcopy /E /I "F:\Development\Tools\SpecWeft" "C:\Path\To\SpecWeft"
```

### 2. Install dependencies

SpecWeft uses pnpm via corepack (no global pnpm install required):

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

SpecWeft exposes an MCP server so you can manage tasks through OpenCode Desktop.

### Build the MCP server

```powershell
pnpm run build
```

### Configure OpenCode Desktop

Add a local stdio MCP server entry pointing at the built server:

```json
{
  "mcpServers": {
    "specweft": {
      "command": "node",
      "args": ["C:\\Path\\To\\SpecWeft\\dist\\mcp\\server.js"],
      "cwd": "C:\\Path\\To\\SpecWeft"
    }
  }
}
```

The exposed tools are:

- `specweft.create_task`
- `specweft.get_task`
- `specweft.list_tasks`
- `specweft.cancel_task`
- `specweft.list_approvals`
- `specweft.decide_approval`
- `specweft.probe_isolation`
- `specweft.git.status` (read-only)
- `specweft.git.diff` (read-only)
- `specweft.git.log` (read-only)
- `specweft.git.branch` (read-only)
- `specweft.git.request_commit` (approval-gated)
- `specweft.git.request_push` (approval-gated)
- `specweft.git.request_merge` (approval-gated)
- `specweft.git.execute` (approval-gated; consumes nonce)

## Optional: Local approval dashboard

Start the loopback-only dashboard server:

```powershell
node dist/src/dashboard/server.js
```

The server prints the assigned port (e.g. `http://127.0.0.1:51585`). Open that URL in your browser, sign in, and manage pending file-write, terminal, and Git approvals.

The dashboard binds to `127.0.0.1` only and is never exposed to the public network.

## Runtime directories

SpecWeft creates runtime artifacts under `runtime/` (relative to the project root):

- `runtime/tasks/<task-id>/` — per-task workspaces (input, workspace, output, approvals, logs, evidence, review)
- `runtime/quarantine/` — rejected or suspicious artifacts

These are git-ignored and local-only.

## What is NOT installed by SpecWeft

Per the SpecWeft security model (§15 and `policies/usage-limits.md`):

- SpecWeft does **not** install, upgrade, or repair OpenCode, Codex CLI, or Claude Code CLI.
- SpecWeft does **not** modify global CLI configuration, PATH, or the Codex shim.
- SpecWeft does **not** enable Windows Sandbox, Hyper-V, Virtual Machine Platform, or Windows Hypervisor Platform.
- SpecWeft does **not** create accounts, change ACLs, or modify firewall rules.

Install those tools separately using their official vendor channels if you want to use the optional Codex Planner or Claude Reviewer adapters.

## Uninstall

SpecWeft is a directory copy. To uninstall, delete the project directory. Optionally delete `runtime/` to remove task workspaces.

## Support

See `docs/troubleshooting.md` for common issues, and `docs/known-limitations.md` for current MVP limitations.
