# Missing Agent Installation Delegation

## Policy
SpecWeft does not silently install, upgrade, repair, or authenticate OpenCode, Codex CLI, or Claude Code CLI. If a required executable is missing, the orchestrator creates a task for the designated installer/operator.

## Delegation payload
- Agent name and required role.
- Operating system and architecture.
- Official vendor installation documentation and distribution channel.
- Required version or supported version range.
- Existing detection result and executable search paths.
- Installation completion checklist.
- Post-install verification commands.

## Verification after operator completion
1. Resolve executable path.
2. Run the official version command.
3. Confirm the version is within the supported range.
4. Confirm non-interactive invocation capability if needed.
5. Check authentication status using the vendor-supported status command.
6. Do not display, store, or request secret tokens.
7. Record the result and resume only after all required checks pass.

## Current ALIF-HOME note
All three CLI agents are installed. Codex has a stale npm shim that points to a missing executable path, while a separate installed binary works by absolute path. This is a command-resolution repair, not a missing-agent installation.
