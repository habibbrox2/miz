# Official Agent Compatibility Baseline

Checked: 2026-12-07 (ALIF-HOME, Windows x64)

## Official latest versions observed

| Agent | Official distribution / registry source | Latest observed version |
|---|---|---:|
| OpenCode CLI | Official OpenCode docs and npm package @opencode/cli | 2.4.5 |
| Codex CLI | OpenAI Codex official docs / npm package @openai/codex | 0.174.0 |
| Claude Code CLI | Anthropic official release feed / npm package @anthropic-ai/claude-code | 2.1.337 |

These are point-in-time compatibility references. Re-check official documentation and the official release channel before changing adapters or installation instructions.

## ALIF-HOME installed state observed

| Agent | Installed version | Finding |
|---|---:|---|
| OpenCode CLI | 2.4.3 | Installed; behind observed latest 2.4.5 |
| Codex CLI | 0.173.0-alpha.4.1 | Binary exists; behind stable registry version 0.174.0 |
| Claude Code CLI | 2.1.326 | Installed; behind observed latest 2.1.337 |

### Codex command resolution issue
- Get-Command codex resolves C:\Users\hrhab\AppData\Roaming\npm\codex.cmd.
- That shim points to a missing binary under ...\Codex\bin\22cfb1d302613eae\codex.exe.
- A working binary was found at ...\Codex\bin\4e09a9cebd63f38b\codex.exe; direct execution reports codex-cli 0.173.0-alpha.4.1.
- Do not silently rewrite PATH or the shim. Diagnose and propose a repair separately, then obtain approval before modifying installation files.
- Do not classify Codex as absent: its binary is present and executable by absolute path.

## Installation delegation rule
If a required CLI is genuinely absent, SpecWeft must not install it itself. Create a scoped installation task and delegate it to the user-designated installer/operator. Verify executable, version, path, and authentication state after completion. Never hand over credentials or ask the operator to expose secrets.

## Update policy
This phase records compatibility requirements and does not upgrade installed tools. Version upgrades and repair of the Codex shim are separate operational changes requiring explicit approval. Prefer official native installers or official package channels; do not use unofficial mirrors.
