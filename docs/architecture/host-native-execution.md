# Host-Native Execution Mode

## Status

Implemented for the terminal approval broker. This mode replaces the separate Windows Sandbox / VM / restricted-token runner for approved broker commands.

## Objective

Run approved commands directly on the user's workstation without provisioning or starting a separate sandbox, VM, Windows Sandbox, restricted token, AppContainer, or Job Object runner.

## Runtime behavior

- Commands are launched by Node.js `child_process.spawn()`.
- Executable and arguments remain separate array values; `shell: false` is mandatory.
- The working directory is passed directly to the child process.
- The child runs as the same Windows/macOS/Linux user that runs SpecWeft.
- The child receives a minimal environment containing OS runtime variables and explicitly allowlisted variables.
- Stdout and stderr are captured with independent byte limits.
- A timeout terminates the process; on Windows SpecWeft invokes `taskkill /T /F` to request termination of the process tree.
- The broker revalidates policy and consumes a single-use approval before launch.

## Security model and limitations

Host-native execution is **not a sandbox or security boundary**.

The child process inherits the current user's operating-system permissions. It may be able to read, modify, or delete any resource that the user can access, and it may access the network using the user's connectivity.

The approval broker only gates commands that are routed through it. OpenCode, Codex, Claude, MCP servers, shell tools, and other native agent capabilities may execute commands or perform file operations outside the broker. Prompt instructions and MCP approval flows cannot prevent that bypass.

Therefore:

- Use host-native execution only with agents, projects, dependencies, and instructions that you trust.
- Do not run untrusted repositories, untrusted skills, or untrusted MCP servers with write/terminal capabilities.
- Keep backups and use Git commits before substantial agent work.
- Do not run OpenCode, Codex, Claude, or SpecWeft elevated as Administrator unless the task genuinely requires it.
- Keep secrets and unrelated sensitive directories out of the project context.
- Review diffs and command proposals; do not assume approval prompts are a complete security barrier.
- Use a separate standard OS account or a real OS isolation technology if strong containment is required.

## Process supervision is not containment

Timeouts, output caps, argument arrays, environment filtering, and best-effort process-tree termination improve reliability and reduce accidental exposure. They do not stop a process from using the current user's permissions, opening network connections, or spawning workarounds.

## Legacy Windows runner

The previous `windows-boundary.ts` and `win-job-runner/MadeInZinjiraSandboxRunner.cs` implementation is no longer used by the terminal approval broker. It may remain in the repository as legacy/reference code, but must not be described as an active sandbox or required runtime dependency. The read-only isolation probe is diagnostic only and does not select or launch the execution mode.

## Verification requirements

- Confirm that the broker launches the exact executable and argument array without shell interpolation.
- Confirm non-zero exit codes are reported.
- Confirm stdout/stderr capture limits are respected.
- Confirm timeout handling is reported.
- Confirm allowlisted environment behavior.
- Confirm approval is revalidated and consumed before the command is launched.
- Confirm documentation never describes host-native execution as sandboxed or OS-isolated.
