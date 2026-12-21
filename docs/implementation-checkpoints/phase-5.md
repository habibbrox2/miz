# Phase 5 — Model Switch Guard

- Status: IMPLEMENTED; live Desktop E2E remains pending

## Implementation
- OpenCode context hook compares active provider/model identity against the persisted checkpoint.
- A detected model/provider change moves the checkpoint to `switch-pending`.
- Mutating tools are removed from the replacement model's context.
- Permission evaluation independently denies write/terminal actions until the exact checkpoint SHA-256 is acknowledged through `made-in-zinjira.queue.resume_ack`.

## Verification
- Plugin integration test covers model change, write denial, acknowledgement and restored write access.
- Full Vitest: 172 passed.

## Limitations
- OpenCode UI model changes are guarded by the plugin.
- Model switches inside Codex/Claude or across separate CLI applications cannot be intercepted by the OpenCode plugin; use the MCP prepare/resume protocol.
