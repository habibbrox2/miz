# SpecWeft Approval Protocol

## Status
Normative design contract; not yet implemented. This protocol does not itself enforce operating-system permissions.

## Approval classes
- `file.write`: create or replace one exact file target through the promotion broker.
- `file.move`: move one exact source to one exact destination; disabled until explicitly implemented.
- `terminal.execute`: run one exact executable with one exact argument vector and working directory inside the restricted execution boundary.
- `git.commit`, `git.push`, `git.merge`, `git.remote.change`: separate explicit permissions; disabled by default.
- `network.egress`: task-specific destination allowlist; denied by default.
- `file.delete`: disabled by default and requires a separately designed approval class.

## Required approval claims
Every approval request must include:
- `approval_id`, `nonce`, `user_id`, and authenticated session reference.
- `task_id`, `project_id`, `agent_session_id`, and policy version.
- `operation` and exact target path or executable/argument vector/working directory.
- `content_sha256` for file writes and `expected_target_state` for replacements.
- A concise human-readable purpose and risk summary.
- `created_at`, `expires_at`, and maximum one-time use.

The server generates IDs, nonce, timestamps, and hashes from the exact proposed bytes. The agent cannot choose or alter authorization claims after approval.

## Decision lifecycle
`proposed -> pending -> approved | denied | expired -> consumed | cancelled`

- Approval requires an authenticated human action in the trusted dashboard.
- The agent cannot approve its own request or invoke the approval decision endpoint.
- A deny, timeout, disconnect, session revocation, policy change, or expiry cancels the operation.
- A nonce is single-use and consumed atomically before the operation starts.
- Replays and duplicate consumption fail closed.
- Any change to the path, bytes/hash, target state, executable, arguments, working directory, operation, task, agent session, or policy version requires a new approval.

## File-write protocol
1. Agent prepares candidate output in its task workspace when following the SpecWeft workflow; the workspace is not an OS-enforced boundary.
2. Trusted service reads the candidate and computes SHA-256.
3. Service resolves and validates the target path against the project allowlist; rejects links, traversal, device paths, and excluded paths.
4. Approval UI or MCP surface displays exact target, operation, diff, content hash, expected prior state, and risk.
5. Human approves or denies the brokered write.
6. Promotion broker revalidates approval, nonce, path, hash, target state, and policy immediately before writing.
7. Broker writes the exact approved bytes; it does not execute agent-supplied shell commands.
8. Broker records metadata-only outcome and consumes the approval. This flow only applies when the agent uses the broker; native tools may write directly outside it.

## Terminal protocol
1. Agent submits a structured executable path, argument array, working directory, environment allowlist, and requested capabilities.
2. Policy engine validates executable identity, arguments, working directory, environment, and task scope.
3. Dashboard shows the exact command and risk; human approves or denies.
4. Executor launches directly on the host with shell disabled and the exact executable/argument array.
5. Output is bounded and a timeout is applied; Windows process-tree termination is best-effort. The child inherits the current user's permissions.
6. Approval is single-use and bound to the exact command claims. Any mutation requires a new approval.

## Failure semantics
Fail closed on malformed requests, unknown policy versions, missing claims, hash mismatch, path canonicalization ambiguity, reparse-point changes, target-state changes, timeout, disconnect, expired session, nonce replay, or broker failure. Host-native mode cannot prove OS isolation; it is only suitable for trusted local workloads. Never claim broker approval prevents native agent tools from using other execution routes.

## Audit requirements
Record approval ID, task/project/agent IDs, operation class, canonical target identifier, content hash (not content), decision, timestamps, executor result, and failure reason. Never log secrets, credentials, private file contents, or raw environment variables.

## Required tests
Allow, deny, timeout, expiry, disconnect, replay, changed hash, changed path, changed target state, wrong task/session, revoked user session, malformed claims, broker crash, atomic-promotion failure, and concurrent approval consumption.
