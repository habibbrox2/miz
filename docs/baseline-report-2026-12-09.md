# SpecWeft Baseline Report — 2026-12-09 (ALIF-HOME)

**Source:** Phase 0 read-only environment audit per `docs/specifications/complete-mvp-implementation-master-instruction.md`.
**Status:** All checks read-only. No files modified during audit.

## 1. Windows environment

| Item | Observed |
|---|---|
| OS | Windows 10 Pro, build 19045 (22H2), x64 |
| Machine | ALIF-HOME (Dell Latitude E7270) |
| CPU | Intel Core i5-6300U, 2 cores / 4 threads |
| RAM | 12.4 GB total; ~2.9 GB free at inspection time |
| PowerShell | 5.1.19041.7844 (Desktop) |
| Node.js / npm | v24.22.1 / 11.19.1 |
| Git | 2.56.0.windows.3 |
| Disk C: | ~11 GB free (docs previously recorded 12.74 GB) |
| Disk F: | ~58 GB free |
| Hypervisor | `systeminfo`: "A hypervisor has been detected" (VBS/VMP evidence); CIM reports firmware virtualization = false (contradiction noted in `docs/architecture/resource-feasibility.md`, unresolved) |
| Windows features (prior read-only record) | Sandbox: Disabled; Hyper-V: Disabled; VMP: Enabled; VHP: Disabled |

## 2. Agent CLIs (Codex state changed since docs were written)

| Agent | Installed | Running | Finding |
|---|---|---|---|
| OpenCode CLI | 2.4.3 | 2.4.3 + Desktop (port 28894) | Behind observed latest 2.4.5 |
| Codex CLI | 0.174.0 | 0.174.0 | **Shim now works**: `%APPDATA%\npm\codex.cmd` → `...\OpenAI\Codex\bin\79f2a96ec42073e9\codex.exe` (exists, reports 0.174.0) |
| Claude Code CLI | 2.1.326 | process runs 2.1.337 | Minor drift; behind observed latest 2.1.337 |
| CCR gateway | @musistudio/claude-code-router 3.1.5 | `127.0.0.1:3456/3458` | Matches provider-compatibility docs |

⚠️ `docs/agent-compatibility.md` and `docs/workflows/missing-agent-installation.md` still record the Codex shim as broken (stale `22cfb1d3...` path). That record is outdated.

## 3. Package state

- No `package.json`, lockfile, `tsconfig.json`, or `node_modules` anywhere in the project.
- `src/` contains 8 empty directories (`core`, `blueprint`, `agents/{opencode,codex,claude}`, `security`, `workspace`, `verification`, `mcp`) — zero source files.
- `schemas/`, `skills/`, `tests/` referenced by README do not exist.
- npm global: only `@musistudio/claude-code-router@3.1.5`; registry = default npmjs.
- pnpm: **not installed**; corepack 0.36.0 available (ships with Node 24).

## 4. Git status

**`F:\Development\Tools\SpecWeft` is NOT a Git repository** (no `.git`). Nothing can be diffed, branched, or checkpointed until a repo exists.

## 5. Implementation status

| Component | Status |
|---|---|
| Orchestrator / state machine | Not implemented |
| Blueprint engine / schema | Format spec only |
| Agent adapters | Not implemented |
| Approval service / dashboard | Not implemented |
| Policy engine | Not implemented |
| Workspace + broker | Not implemented |
| OS execution boundary | Design + test plan only |
| Verification engine | Not implemented |
| Tests | No test infrastructure |

All architecture/specification docs are explicitly marked "not implemented." Design is mature; runtime is absent.

## 6. Security risks (baseline)

1. **No OS enforcement exists** — agents run with full interactive-user power; docs correctly warn this is not a security boundary.
2. **Codex Desktop experiment** (2026-12-09): write occurred with "Ask for approval" but no visible prompt → UI approval unreliable.
3. **Interactive admin identity** hosts all agent processes; SpecWeft path has `Authenticated Users: Modify` → any agent can write the project today.
4. **RAM/disk pressure** (2.9 GB free RAM, 11 GB C:) constrains VM/sandbox prototypes and parallel agents.
5. **Contradictory virt/hypervisor evidence** unresolved (BIOS confirmation still pending, read-only manual check required).

## 7. Implementation blockers

1. No Git repository — blocks diff-based review workflow and safe change management.
2. No package/build/test infrastructure — no way to run the required test suite.
3. Empty `src/` — 100% of runtime implementation remains.
4. OS isolation primitive undecided — Phase 6 gate; BIOS/feature facts partially stale.
5. Phase 1 residuals (Codex tool-call schema, Claude default model) — do not block OpenCode-only implementation; known limitations.
6. Approval engine referenced by AGENTS.md doesn't exist yet.
