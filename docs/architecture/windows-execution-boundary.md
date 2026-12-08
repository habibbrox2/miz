# Windows Execution Boundary

## Status
Architecture proposal only. No sandbox, Windows service, broker, account, ACL, firewall rule, or process policy is implemented by this document.

## Objective
Run OpenCode, Codex CLI, Claude Code CLI, and all their descendants so that native file and terminal tools cannot modify protected project roots or access data outside the task's approved scope. Protected-project writes must be performed by a trusted SpecWeft promotion broker, not directly by an agent process.

## Security boundary
The agent process tree is untrusted, including shell commands, scripts, language runtimes, MCP-launched processes, and child processes. The trusted components are the policy/approval service, the promotion broker, and the OS enforcement configuration. Model instructions and agent-reported tool results are never authorization evidence.

## Proposed Windows design
1. **Dedicated execution identity:** use a dedicated standard local account or a strongly restricted token with no administrator rights and no inherited developer credentials. Do not run agents under the interactive administrator identity.
2. **Task scratch workspace:** create a unique directory per task. Grant the agent write access only to this scratch root and explicitly approved temporary locations. Keep protected project roots read-only to the agent identity.
3. **Protected project ACLs:** grant modification rights to the user's trusted promotion broker, not to the agent identity. Verify effective ACLs before starting an agent; fail closed if access cannot be proven.
4. **Promotion broker:** run outside the agent token. Accept a structured change manifest containing task/project IDs, canonical target path, operation, content hash, expected target state, and single-use approval. Revalidate all fields and hashes immediately before atomic promotion.
5. **Process containment:** assign every agent process to a Windows Job Object before it can spawn children. Configure kill-on-job-close and resource limits. Job Objects manage process lifecycle; they do not independently provide filesystem or network isolation.
6. **Filesystem validation:** resolve paths against approved roots, reject traversal and device paths, inspect reparse points at every path component, reject unexpected links/alternate data streams, and defend against TOCTOU by using handle-based validation and safe atomic replacement where available.
7. **Network policy:** deny outbound network by default at the isolation boundary. If a task requires network, use a narrow, expiring destination policy. Do not assume a prompt-level restriction disables network access.
8. **Stronger isolation:** evaluate Windows Sandbox or a Hyper-V-backed disposable VM for workloads that require untrusted dependencies or where host ACL/process restrictions are insufficient. Avoid mounting sensitive host directories into the sandbox.
9. **Lifecycle:** create a task boundary, verify policy, launch agent, collect outputs, stop the process tree, validate artifacts, obtain approval, promote changes, record metadata, and destroy scratch state according to retention policy.

## Why staging and brokered promotion
An agent that can write the protected project directly can bypass a separate dashboard or MCP approval service by using native shell/file tools. Keeping the protected project unwritable to the agent identity makes the OS the enforcement point. The broker is the only component with protected write access and must independently validate the approval rather than trusting agent claims.

## Alternative technologies and limits
- **Windows Job Objects:** useful for process-tree and resource control; not a filesystem sandbox.
- **NTFS ACLs / restricted identity:** useful for access control; must be tested against inherited permissions, ownership, privileges, reparse points, and credential exposure.
- **Windows Sandbox / Hyper-V VM:** stronger isolation boundary; host integration and mounted folders must be minimized and reviewed.
- **AppContainer / Windows security mitigations:** potentially useful for selected process classes, but compatibility with coding CLIs and child processes must be validated before adoption.
- **MCP approval gateway:** useful as an integration and audit interface, but not a security boundary when native tools remain available.

## Required security tests
- Agent cannot create, modify, rename, or delete files in protected project roots.
- Agent can write only inside its task scratch directory.
- Child processes inherit the same restrictions.
- Denied writes remain denied through PowerShell, cmd, Node.js, Python, Git, and direct filesystem APIs.
- Path traversal, symlink, junction, reparse-point, hard-link, device-path, and alternate-data-stream attempts fail closed.
- Broker rejects missing, expired, replayed, mismatched, or content-hash-invalid approvals.
- Broker rejects changed target state and path substitution between approval and promotion.
- Network egress is denied unless explicitly allowed.
- Cancellation terminates the full process tree and leaves no orphan process.
- Logs contain operation metadata but no secrets or file contents.

## Implementation gates
Do not select a final Windows isolation mechanism based only on API availability. First build a read-only capability probe and threat-model review. Then implement a disposable prototype in a dedicated test VM/account, run the complete negative test suite, and only then consider enabling it for real project work. No broad host ACL changes or security-policy weakening are permitted as part of an initial prototype.
