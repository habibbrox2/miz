import { Plugin } from "@opencode/plugin";
import type { Context as OpenCodePluginContext } from "@opencode/plugin/promise/plugin";
import { randomUUID } from "node:crypto";
import path from "node:path";
import {
  TaskOrchestrationStore,
  defaultOrchestrationStatePath,
} from "../../src/core/task-orchestration-store.js";

const MUTATING_ACTION = /(^|[\s./:_-])(write|edit|patch|bash|shell|terminal|execute)([\s./:_-]|$)/i;
const MUTATING_TOOL = /(write|edit|patch|bash|shell|terminal|apply.?patch)/i;

function projectIdFor(ctx: OpenCodePluginContext): string {
  const id = ctx.location?.project?.id;
  return typeof id === "string" && id.length > 0
    ? id
    : path.resolve(ctx.location?.directory ?? process.cwd()).toLowerCase();
}

function removeWriteTools(tools: Record<string, unknown> | undefined): void {
  if (!tools) return;
  for (const name of Object.keys(tools)) {
    if (MUTATING_TOOL.test(name) && !name.toLowerCase().includes("specweft.queue.")) {
      delete tools[name];
    }
  }
}

export default Plugin.define({
  id: "specweft.task-orchestration",
  async setup(ctx: any) {
    const projectId = projectIdFor(ctx);
    const store = new TaskOrchestrationStore({
      statePath: defaultOrchestrationStatePath(),
      defaultLeaseMs: 5 * 60_000,
    });

    const enqueuePrompt = async (event: any, rawText: string) => {
      const taskId = `${event.sessionID}:${event.messageID || randomUUID()}`;
      const entry = await store.enqueue({
        taskId,
        projectId,
        title: rawText.split(/\r?\n/, 1)[0].trim().slice(0, 80) || "Queued user task",
        description: rawText,
        requestedBySessionId: event.sessionID,
      });
      event.delivery = "queue";
      event.metadata = {
        ...event.metadata,
        specweft: {
          projectId,
          taskId: entry.taskId,
          sequence: entry.sequence,
          requestedBySessionId: event.sessionID,
          queueStatus: entry.status,
        },
      };
      // Append rather than prepend so existing attachment/agent-mention offsets
      // in the user's original prompt remain valid.
      event.prompt.text = `${event.prompt.text}

[SPECWEFT QUEUED TASK]
Project ID: ${projectId}
Task ID: ${entry.taskId}
Queue sequence: ${entry.sequence}

This request is durably queued. Do not implement it directly from this prompt.
After the current task releases its project lease, call specweft.queue.claim_next
with this project ID and your OpenCode session ID (waitMs up to 120000).
Execute the exact task returned by the FIFO queue, checkpoint milestones, and
release the lock only after verification. If an earlier queued task is returned,
finish that task first and then continue claiming FIFO tasks.`;
    };

    await ctx.session.hook("prompt", async (event: any) => {
      const rawText = String(event.prompt?.text ?? "").trim();
      if (!rawText) return;
      // Only execution lifecycle events mark a session as running. A queued
      // prompt must remain eligible for the automatic resume nudge.

      event.metadata = {
        ...event.metadata,
        specweftContext: { projectId, sessionID: event.sessionID },
      };

      const activeLock = await store.getLockStatus(projectId);
      const resumeMatch = rawText.match(/^\/specweft-resume\s+(\S+)/i);
      if (resumeMatch) {
        const entry = await store.getQueueEntry(resumeMatch[1]);
        event.delivery = "queue";
        event.metadata = {
          ...event.metadata,
          specweftResume: { projectId, taskId: resumeMatch[1] },
        };
        event.prompt.text = entry && entry.status === "queued"
          ? `[SPECWEFT AUTOMATIC RESUME]
Task ID: ${entry.taskId}
Queue sequence: ${entry.sequence}
Title: ${entry.title}

Resume this exact queued task from its verified checkpoint. Do not start any later task.
The SpecWeft context hook will acquire the FIFO execution lease. Reconcile the checkpoint
and current Git diff before editing, and acknowledge any pending model-switch checkpoint.`
          : `[SPECWEFT RESUME NOTICE]
Task ${resumeMatch[1]} is no longer queued. Inspect the current project queue and active lock; do not start duplicate work.`;
        return;
      }

      if (/^\/steer\s+/i.test(rawText)) {
        if (!activeLock || activeLock.ownerSessionId !== event.sessionID) {
          throw new Error("Only the active task's owning session can steer its current task.");
        }
        // Replace the control prefix with equal-length whitespace so attachment
        // and agent-mention offsets remain stable.
        event.prompt.text = event.prompt.text.replace(/^\/steer(?=\s)/i, "      ");
        return;
      }

      if (/^\/cancel-active(?:\s|$)/i.test(rawText)) {
        if (!activeLock || activeLock.ownerSessionId !== event.sessionID) {
          throw new Error("Only the active task's owning session can explicitly cancel it.");
        }
        await store.cancelActiveTask({
          projectId,
          taskId: activeLock.taskId,
          ownerSessionId: event.sessionID,
          lockToken: activeLock.token,
        });
        const replacement = rawText.replace(/^\/cancel-active\s*/i, "").trim();
        if (replacement) {
          await enqueuePrompt(event, replacement);
        } else {
          event.prompt.text = `${event.prompt.text}

[SpecWeft control: the active task was explicitly cancelled by the user. Do not continue its implementation.]`;
        }
        return;
      }

      const forceQueue = /^\/queue(?:\s|$)/i.test(rawText);
      const requestText = forceQueue
        ? rawText.replace(/^\/queue\s*/i, "").trim()
        : rawText;
      if (forceQueue) {
        const prefixLength = event.prompt.text.match(/^\/queue\s*/i)?.[0].length ?? 0;
        event.prompt.text = " ".repeat(prefixLength) + event.prompt.text.slice(prefixLength);
      }
      // Every user request enters the durable FIFO, including the first task
      // in an idle project. Otherwise the first prompt would bypass the lock.
      if (requestText.length > 0) {
        await enqueuePrompt(event, requestText);
      }
    });

    await ctx.session.hook("context", async (event: any) => {
      let lock = await store.getLockStatus(projectId);
      const sessionID = event.sessionID as string;

      if (!lock || Date.parse(lock.expiresAt) <= Date.now()) {
        const pending = await store.listQueue({ projectId, status: "queued" });
        const next = pending[0];
        if (next?.requestedBySessionId === sessionID) {
          const claimed = await store.claimNext({
            projectId,
            ownerSessionId: sessionID,
            ownerPid: process.pid,
            leaseMs: 5 * 60_000,
          });
          lock = claimed?.lock ?? await store.getLockStatus(projectId);
          if (claimed) nudgedTasks.delete(claimed.entry.taskId);
        }
      }

      if (lock && lock.ownerSessionId === sessionID && Date.parse(lock.expiresAt) > Date.now()) {
        try {
          lock = await store.heartbeat({
            projectId,
            taskId: lock.taskId,
            ownerSessionId: sessionID,
            lockToken: lock.token,
            leaseMs: 5 * 60_000,
          });
        } catch {
          lock = await store.getLockStatus(projectId);
        }
      }

      const ownsLease = !!lock &&
        lock.ownerSessionId === sessionID &&
        Date.parse(lock.expiresAt) > Date.now();
      let checkpoint = ownsLease ? await store.getCheckpoint(lock!.taskId) : undefined;
      const resolvedModelId =
        typeof event.model?.modelID === "string"
          ? event.model.modelID
          : typeof event.model?.id === "string"
            ? event.model.id
            : undefined;
      const model = {
        kind: "opencode" as const,
        sessionId: sessionID,
        model: resolvedModelId,
        provider: typeof event.model?.providerID === "string" ? event.model.providerID : undefined,
      };

      if (ownsLease && !checkpoint) {
        const queueEntry = await store.getQueueEntry(lock!.taskId);
        checkpoint = await store.saveCheckpoint({
          taskId: lock!.taskId,
          projectId,
          ownerSessionId: sessionID,
          lockToken: lock!.token,
          userRequest: queueEntry?.description ?? "Recover active task from the project queue.",
          completedSteps: [],
          remainingSteps: ["Reconcile the task against the current Git/workspace state."],
          nextAction: "Inspect the current diff and workspace read-only, then record a detailed checkpoint before further edits.",
          changedFiles: [],
          git: {},
          tests: [],
          knownBlockers: ["Initial durable checkpoint created automatically; verify existing work before making changes."],
          agent: model,
        });
      } else if (
        ownsLease &&
        checkpoint &&
        checkpoint.status === "active" &&
        model.model &&
        checkpoint.agent.model &&
        (model.model !== checkpoint.agent.model || model.provider !== checkpoint.agent.provider)
      ) {
        checkpoint = await store.prepareModelSwitch({
          taskId: checkpoint.taskId,
          projectId: checkpoint.projectId,
          ownerSessionId: sessionID,
          lockToken: lock!.token,
          userRequest: checkpoint.userRequest,
          specificationHash: checkpoint.specificationHash,
          completedSteps: checkpoint.completedSteps,
          remainingSteps: checkpoint.remainingSteps,
          nextAction: checkpoint.nextAction,
          changedFiles: checkpoint.changedFiles,
          git: checkpoint.git,
          tests: checkpoint.tests,
          knownBlockers: checkpoint.knownBlockers,
          agent: model,
        });
      }

      const resumeAcknowledged = !checkpoint || checkpoint.status === "active";

      if (!ownsLease || !resumeAcknowledged) removeWriteTools(event.tools);

      event.system.push({
        type: "text",
        text: [
          "SPECWEFT PERSISTENT TASK POLICY:",
          `Project ID: ${projectId}`,
          `OpenCode session ID: ${sessionID}`,
          "Before implementing a new task, create/enqueue it in SpecWeft and claim it with specweft.queue.claim_next.",
          "Never start a queued task while another project lease is active. Use FIFO sequence order.",
          "If claim_next returns no task because another session owns the lease, wait with waitMs instead of editing.",
          "Checkpoint after meaningful milestones. SpecWeft automatically detects OpenCode model/provider changes and marks the active checkpoint switch-pending. The replacement model must read the checkpoint and current diff, then call specweft.queue.resume_ack with the exact checkpoint hash before any edit.",
          "Keep the lease alive with specweft.queue.heartbeat. Complete through specweft.queue.release only after tests and verification.",
          "New user prompts during an active task are queued automatically. Prefix a clarification with /steer to deliver it to the active task; use /cancel-active for explicit cancellation.",
          ownsLease && resumeAcknowledged
            ? `This session owns active task ${lock!.taskId}; the project write lease is valid. Checkpoint hash: ${checkpoint?.integritySha256 ?? "not yet created"}.`
            : ownsLease && checkpoint
              ? `This session owns task ${lock!.taskId}, but its checkpoint is ${checkpoint.status}. Write access is blocked. Read the checkpoint (hash ${checkpoint.integritySha256}), reconcile the current diff read-only, and acknowledge it with specweft.queue.resume_ack.`
              : "This session does not currently own a valid project write lease. Do not use write/edit/patch/bash tools until a FIFO task is claimed.",
        ].join("\n"),
      });

      if (!ownsLease || !resumeAcknowledged) removeWriteTools(event.tools);
    });

    await ctx.permission.hook("evaluate", async (event: any) => {
      const target = [event.action, ...(event.resources ?? [])].join(" ").toLowerCase();
      if (!MUTATING_ACTION.test(target)) return;
      if (target.includes("specweft.queue.")) return;

      const lock = await store.getLockStatus(projectId);
      const ownsLease = !!lock &&
        lock.ownerSessionId === event.sessionID &&
        Date.parse(lock.expiresAt) > Date.now();
      const checkpoint = ownsLease ? await store.getCheckpoint(lock!.taskId) : undefined;
      if (!ownsLease || (checkpoint && checkpoint.status !== "active")) {
        event.effect = "deny";
        event.message =
          "SpecWeft blocked this write/terminal action: this session does not own a valid project execution lease, or the checkpoint has not been acknowledged after resume.";
      }
    });

    const runningSessions = new Set<string>();
    const nudgedTasks = new Set<string>();

    const nudgeNextQueuedTask = async () => {
      await store.recoverExpiredLeases();
      const lock = await store.getLockStatus(projectId);
      // Any remaining lock blocks a new claim, even if its lease expired but
      // the owner process is still alive or its liveness is ambiguous.
      if (lock) return;

      const next = (await store.listQueue({ projectId, status: "queued" }))[0];
      if (
        !next?.requestedBySessionId ||
        nudgedTasks.has(next.taskId) ||
        runningSessions.has(next.requestedBySessionId)
      ) return;

      nudgedTasks.add(next.taskId);
      try {
        // OpenCode V2 prompt() routes through the admission hook; the reserved
        // /specweft-resume prefix bypasses task creation and preserves FIFO ID.
        await ctx.session.prompt({
          sessionID: next.requestedBySessionId,
          text: `/specweft-resume ${next.taskId}`,
        });
      } catch {
        nudgedTasks.delete(next.taskId);
      }
    };

    const heartbeatTimer = setInterval(() => {
      void (async () => {
        const lock = await store.getLockStatus(projectId);
        if (lock && runningSessions.has(lock.ownerSessionId) && Date.parse(lock.expiresAt) > Date.now()) {
          try {
            await store.heartbeat({
              projectId,
              taskId: lock.taskId,
              ownerSessionId: lock.ownerSessionId,
              lockToken: lock.token,
              leaseMs: 5 * 60_000,
            });
          } catch {
            // A lost lease is never silently reacquired by the old owner.
          }
        }
        await nudgeNextQueuedTask();
      })().catch(() => {
        // Background maintenance is retried on the next tick; never crash the plugin.
      });
    }, 15_000);

    const controller = new AbortController();
    void (async () => {
      try {
        for await (const event of ctx.event.subscribe({
          types: [
            "session.execution.started",
            "session.execution.succeeded",
            "session.execution.failed",
            "session.execution.interrupted",
            "session.deleted",
          ],
          signal: controller.signal,
        })) {
          const sessionID = (event as any).data?.sessionID;
          if (typeof sessionID !== "string") continue;

          if (event.type === "session.execution.started") {
            runningSessions.add(sessionID);
            continue;
          }

          runningSessions.delete(sessionID);
          const lock = await store.getLockStatus(projectId);
          if (lock?.ownerSessionId === sessionID) {
            try {
              // A finished turn without an explicit verified completion is
              // paused and requeued; it is never silently marked complete.
              await store.release({
                projectId,
                taskId: lock.taskId,
                ownerSessionId: sessionID,
                lockToken: lock.token,
                outcome: "paused",
              });
              const entry = await store.getQueueEntry(lock.taskId);
              if (entry?.status === "paused") await store.requeuePaused(lock.taskId);
            } catch {
              // Expired-but-live owners remain blocked; dead owners recover on the timer.
            }
          }

          nudgedTasks.clear();
          await nudgeNextQueuedTask();
        }
      } catch {
        // The event stream is volatile; the lease timer remains the recovery path.
      }
    })();

    void nudgeNextQueuedTask().catch(() => undefined);

    return () => {
      controller.abort();
      clearInterval(heartbeatTimer);
    };
  },
});
