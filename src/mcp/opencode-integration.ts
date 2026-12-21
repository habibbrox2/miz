/**
 * Made in Zinjira OpenCode integration — MCP tool surface.
 *
 * Per docs/architecture/overview.md §55: "OpenCode MCP adapter only if it is the
 *
 * Exposes Made in Zinjira operations as MCP tools so the user can manage workflows through
 * OpenCode Desktop. All protected operations (file writes, terminal commands, git
 * writes) require separate user approval through the approval brokers; this surface
 * only initiates, inspects, and decides approvals — it never bypasses them.
 */

import { TaskManager } from "../core/task-manager.js";
import { GitService } from "../core/git-service.js";
import { ApprovalManager } from "../security/approval-manager.js";
import { probeIsolation } from "../security/isolation-probe.js";
import { TaskOrchestrationStore, type CheckpointInput, type QueueStatus } from "../core/task-orchestration-store.js";
import type { DeepSeekHarnessBridge, DshTaskDelegation } from "../deepseek-harness-bridge.js";
import { ALL_STATES } from "../core/state-machine.js";
import type { TaskImport } from "../core/persistence.js";

/** Canonical MCP tool prefix for Made in Zinjira. */
export const TOOL_PREFIX = "made-in-zinjira.";
/** Legacy SpecWeft tool prefix, kept as a backward-compatible alias. */
export const LEGACY_TOOL_PREFIX = "specweft.";

/** Map a tool name or its legacy alias to the canonical Made in Zinjira name. */
export function canonicalToolName(name: string): string {
  return name.startsWith(LEGACY_TOOL_PREFIX)
    ? `${TOOL_PREFIX}${name.slice(LEGACY_TOOL_PREFIX.length)}`
    : name;
}

/** Wires the task + approval + git surface for MCP tool handlers. */
export interface IntegrationDeps {
  taskManager: TaskManager;
  gitService: GitService;
  approvalManager: ApprovalManager;
  orchestrationStore?: TaskOrchestrationStore;
}

/** Result shape for MCP tool calls. */
export interface McpToolResult {
  readonly ok: boolean;
  readonly data?: unknown;
  readonly error?: string;
}

export class OpencodeIntegration {
  private taskManager: TaskManager;
  private gitService: GitService;
  private approvalManager: ApprovalManager;
  private orchestrationStore?: TaskOrchestrationStore;
  private dshBridge?: DeepSeekHarnessBridge;

  constructor(deps: IntegrationDeps) {
    this.taskManager = deps.taskManager;
    this.gitService = deps.gitService;
    this.approvalManager = deps.approvalManager;
    this.orchestrationStore = deps.orchestrationStore;
  }

  private async getDshBridge(): Promise<DeepSeekHarnessBridge> {
    if (this.dshBridge) return this.dshBridge;
    let module: typeof import("../deepseek-harness-bridge.js");
    try {
      module = await import("../deepseek-harness-bridge.js");
    } catch {
      throw new Error("DeepSeek Harness integration is not available in this package build");
    }
    this.dshBridge = new module.DeepSeekHarnessBridge({
      config: {},
      orchestrationStore: this.orchestrationStore,
      approvalManager: this.approvalManager,
    });
    return this.dshBridge;
  }

  /** All MCP tools exposed to OpenCode Desktop, with input schemas. */
  getTools() {
    const tools = [
      {
        name: "made-in-zinjira.create_task",
        description: "Create a new Made in Zinjira task in a project.",
        inputSchema: {
          type: "object" as const,
          properties: {
            projectId: { type: "string" },
            title: { type: "string" },
            description: { type: "string" },
            classification: { type: "string", enum: ["small", "medium", "complex", "critical"] },
            priority: { type: "string", enum: ["low", "normal", "high"] },
          },
          required: ["projectId", "title", "description"],
        },
      },
      {
        name: "made-in-zinjira.get_task",
        description: "Get the status of a Made in Zinjira task.",
        inputSchema: {
          type: "object" as const,
          properties: { taskId: { type: "string" } },
          required: ["taskId"],
        },
      },
      {
        name: "made-in-zinjira.list_tasks",
        description: "List Made in Zinjira tasks, optionally filtered by status or project.",
        inputSchema: {
          type: "object" as const,
          properties: {
            status: { type: "string" },
            projectId: { type: "string" },
          },
        },
      },
      {
        name: "made-in-zinjira.transition_task",
        description: "Advance a task through its validated lifecycle. Implementation start/completion/failure require the active project lock.",
        inputSchema: {
          type: "object" as const,
          properties: {
            taskId: { type: "string" },
            nextStatus: { type: "string", enum: [...ALL_STATES] },
            ownerSessionId: { type: "string" },
            lockToken: { type: "string" },
          },
          required: ["taskId", "nextStatus"],
        },
      },
      {
        name: "made-in-zinjira.queue.list",
        description: "List persistent FIFO queue entries for a project.",
        inputSchema: {
          type: "object" as const,
          properties: {
            projectId: { type: "string" },
            status: { type: "string", enum: ["queued", "active", "paused", "completed", "cancelled"] },
          },
        },
      },
      {
        name: "made-in-zinjira.queue.claim_next",
        description: "Atomically claim the next FIFO task and acquire the project's execution lease.",
        inputSchema: {
          type: "object" as const,
          properties: {
            projectId: { type: "string" },
            ownerSessionId: { type: "string" },
            leaseMs: { type: "number" },
            waitMs: { type: "number", description: "Optional wait for a preceding task's lease to release (max 120000 ms)." },
          },
          required: ["projectId", "ownerSessionId"],
        },
      },
      {
        name: "made-in-zinjira.queue.heartbeat",
        description: "Renew an owned project execution lease.",
        inputSchema: {
          type: "object" as const,
          properties: {
            projectId: { type: "string" },
            taskId: { type: "string" },
            ownerSessionId: { type: "string" },
            lockToken: { type: "string" },
            leaseMs: { type: "number" },
          },
          required: ["projectId", "taskId", "ownerSessionId", "lockToken"],
        },
      },
      {
        name: "made-in-zinjira.queue.release",
        description: "Release an owned execution lease after completing, pausing, or re-queuing the task.",
        inputSchema: {
          type: "object" as const,
          properties: {
            projectId: { type: "string" },
            taskId: { type: "string" },
            ownerSessionId: { type: "string" },
            lockToken: { type: "string" },
            outcome: { type: "string", enum: ["completed", "paused", "queued"] },
          },
          required: ["projectId", "taskId", "ownerSessionId", "lockToken", "outcome"],
        },
      },
      {
        name: "made-in-zinjira.queue.checkpoint",
        description: "Persist an integrity-protected checkpoint for the currently owned task.",
        inputSchema: {
          type: "object" as const,
          properties: {
            taskId: { type: "string" },
            projectId: { type: "string" },
            ownerSessionId: { type: "string" },
            lockToken: { type: "string" },
            userRequest: { type: "string" },
            specificationHash: { type: "string" },
            completedSteps: { type: "array", items: { type: "string" } },
            remainingSteps: { type: "array", items: { type: "string" } },
            nextAction: { type: "string" },
            changedFiles: { type: "array", items: { type: "string" } },
            git: { type: "object", properties: { branch: { type: "string" }, head: { type: "string" } } },
            tests: { type: "array", items: { type: "object", properties: {
              command: { type: "string" }, result: { type: "string", enum: ["passed", "failed", "skipped", "running"] }, summary: { type: "string" }
            }, required: ["command", "result"] } },
            knownBlockers: { type: "array", items: { type: "string" } },
            agent: { type: "object", properties: {
              kind: { type: "string", enum: ["opencode", "codex", "claude"] }, sessionId: { type: "string" },
              model: { type: "string" }, provider: { type: "string" }
            } },
          },
          required: ["taskId", "projectId", "ownerSessionId", "lockToken", "userRequest", "completedSteps", "remainingSteps", "nextAction", "changedFiles", "git", "tests", "knownBlockers", "agent"],
        },
      },
      {
        name: "made-in-zinjira.queue.prepare_model_switch",
        description: "Checkpoint the active task before a model switch; the project lease remains held.",
        inputSchema: {
          type: "object" as const,
          properties: {
            taskId: { type: "string" }, projectId: { type: "string" }, ownerSessionId: { type: "string" }, lockToken: { type: "string" },
            userRequest: { type: "string" }, specificationHash: { type: "string" },
            completedSteps: { type: "array", items: { type: "string" } }, remainingSteps: { type: "array", items: { type: "string" } },
            nextAction: { type: "string" }, changedFiles: { type: "array", items: { type: "string" } },
            git: { type: "object", properties: { branch: { type: "string" }, head: { type: "string" } } },
            tests: { type: "array", items: { type: "object", properties: {
              command: { type: "string" }, result: { type: "string", enum: ["passed", "failed", "skipped", "running"] }, summary: { type: "string" }
            }, required: ["command", "result"] } },
            knownBlockers: { type: "array", items: { type: "string" } },
            agent: { type: "object", properties: {
              kind: { type: "string", enum: ["opencode", "codex", "claude"] }, sessionId: { type: "string" },
              model: { type: "string" }, provider: { type: "string" }
            } },
          },
          required: ["taskId", "projectId", "ownerSessionId", "lockToken", "userRequest", "completedSteps", "remainingSteps", "nextAction", "changedFiles", "git", "tests", "knownBlockers", "agent"],
        },
      },
      {
        name: "made-in-zinjira.queue.resume_ack",
        description: "Acknowledge the exact checkpoint before the replacement model resumes editing.",
        inputSchema: {
          type: "object" as const,
          properties: {
            projectId: { type: "string" }, taskId: { type: "string" }, ownerSessionId: { type: "string" },
            lockToken: { type: "string" }, expectedCheckpointHash: { type: "string" },
          },
          required: ["projectId", "taskId", "ownerSessionId", "lockToken", "expectedCheckpointHash"],
        },
      },
      {
        name: "made-in-zinjira.dsh.status",
        description: "Report DeepSeek Harness CLI availability, active delegations, and queued count for a project.",
        inputSchema: { type: "object" as const, properties: { projectId: { type: "string" } } },
      },
      {
        name: "made-in-zinjira.dsh.execute",
        description: "Delegate a task to the DeepSeek Harness CLI (or the native read/test/status fallback when no CLI exists). Write-like operations can require approval.",
        inputSchema: {
          type: "object" as const,
          properties: {
            taskId: { type: "string" },
            projectId: { type: "string" },
            userRequest: { type: "string" },
            allowedOperations: { type: "array", items: { type: "string" } },
            forbiddenOperations: { type: "array", items: { type: "string" } },
            timeoutMs: { type: "number" },
            requireApprovalForWrites: { type: "boolean" },
            targetPath: { type: "string" },
            approvalId: { type: "string" },
            userId: { type: "string" },
          },
          required: ["taskId", "projectId", "userRequest", "allowedOperations"],
        },
      },
      {
        name: "made-in-zinjira.dsh.cancel",
        description: "Cancel a running DeepSeek Harness delegation by OpenCode task ID.",
        inputSchema: { type: "object" as const, properties: { taskId: { type: "string" } }, required: ["taskId"] },
      },
      {
        name: "made-in-zinjira.dsh.get_result",
        description: "Retrieve the last DeepSeek Harness execution result for a task ID.",
        inputSchema: { type: "object" as const, properties: { taskId: { type: "string" } }, required: ["taskId"] },
      },
      {
        name: "made-in-zinjira.queue.lock_status",
        description: "Inspect the current execution lease for a project.",
        inputSchema: { type: "object" as const, properties: { projectId: { type: "string" } }, required: ["projectId"] },
      },
      {
        name: "made-in-zinjira.queue.recover",
        description: "Recover expired execution leases by invalidating the old fencing token; checkpointed tasks return to FIFO for verified resume.",
        inputSchema: { type: "object" as const, properties: {} },
      },
      {
        name: "made-in-zinjira.queue.requeue",
        description: "Move a paused task back to the FIFO queue. To revive a user-stopped task, callerSessionId must match the task's requesting session.",
        inputSchema: { type: "object" as const, properties: { taskId: { type: "string" }, callerSessionId: { type: "string" } }, required: ["taskId"] },
      },
      {
        name: "made-in-zinjira.queue.cancel_active",
        description: "Explicitly cancel the active task only when the caller supplies the current owner session and fencing token.",
        inputSchema: {
          type: "object" as const,
          properties: {
            projectId: { type: "string" },
            taskId: { type: "string" },
            ownerSessionId: { type: "string" },
            lockToken: { type: "string" },
          },
          required: ["projectId", "taskId", "ownerSessionId", "lockToken"],
        },
      },
      {
        name: "made-in-zinjira.cancel_task",
        description: "Cancel a queued or paused Made in Zinjira task. Active tasks cannot be cancelled through this tool and require an explicit owner/user cancellation workflow.",
        inputSchema: {
          type: "object" as const,
          properties: { taskId: { type: "string" }, reason: { type: "string" } },
          required: ["taskId"],
        },
      },
      {
        name: "made-in-zinjira.list_approvals",
        description: "List pending approvals for a task (or all tasks if omitted).",
        inputSchema: {
          type: "object" as const,
          properties: { taskId: { type: "string" } },
        },
      },
      {
        name: "made-in-zinjira.decide_approval",
        description: "Approve or deny a pending approval request.",
        inputSchema: {
          type: "object" as const,
          properties: {
            approvalId: { type: "string" },
            decision: { type: "string", enum: ["approved", "denied"] },
            decidedBy: { type: "string" },
          },
          required: ["approvalId", "decision", "decidedBy"],
        },
      },
      {
        name: "made-in-zinjira.probe_isolation",
        description: "Run the read-only Windows isolation capability probe.",
        inputSchema: { type: "object" as const, properties: {} },
      },
      // ---- Git (read-only, no approval required) ----
      {
        name: "made-in-zinjira.git.status",
        description: "Get the working tree status for a project (read-only).",
        inputSchema: {
          type: "object" as const,
          properties: { cwd: { type: "string" } },
          required: ["cwd"],
        },
      },
      {
        name: "made-in-zinjira.git.diff",
        description: "Get the working tree diff for a project (read-only).",
        inputSchema: {
          type: "object" as const,
          properties: { cwd: { type: "string" } },
          required: ["cwd"],
        },
      },
      {
        name: "made-in-zinjira.git.log",
        description: "Get the commit log for a project (read-only).",
        inputSchema: {
          type: "object" as const,
          properties: { cwd: { type: "string" } },
          required: ["cwd"],
        },
      },
      {
        name: "made-in-zinjira.git.branch",
        description: "List branches for a project (read-only).",
        inputSchema: {
          type: "object" as const,
          properties: { cwd: { type: "string" } },
          required: ["cwd"],
        },
      },
      // ---- Git (write, requires separate explicit approval) ----
      {
        name: "made-in-zinjira.git.request_commit",
        description: "Request approval to commit changes in a project.",
        inputSchema: {
          type: "object" as const,
          properties: {
            cwd: { type: "string" },
            message: { type: "string" },
            taskId: { type: "string" },
            userId: { type: "string" },
            sessionId: { type: "string" },
          },
          required: ["cwd", "message", "taskId", "userId", "sessionId"],
        },
      },
      {
        name: "made-in-zinjira.git.request_push",
        description: "Request approval to push changes to a remote.",
        inputSchema: {
          type: "object" as const,
          properties: {
            cwd: { type: "string" },
            remote: { type: "string" },
            branch: { type: "string" },
            taskId: { type: "string" },
            userId: { type: "string" },
            sessionId: { type: "string" },
          },
          required: ["cwd", "remote", "branch", "taskId", "userId", "sessionId"],
        },
      },
      {
        name: "made-in-zinjira.git.request_merge",
        description: "Request approval to merge a branch.",
        inputSchema: {
          type: "object" as const,
          properties: {
            cwd: { type: "string" },
            branch: { type: "string" },
            taskId: { type: "string" },
            userId: { type: "string" },
            sessionId: { type: "string" },
          },
          required: ["cwd", "branch", "taskId", "userId", "sessionId"],
        },
      },
      {
        name: "made-in-zinjira.git.execute",
        description: "Execute an approved git operation (commit/push/merge). Consumes the approval nonce.",
        inputSchema: {
          type: "object" as const,
          properties: {
            approvalId: { type: "string" },
            nonce: { type: "string" },
            operation: { type: "string", enum: ["commit", "push", "merge"] },
            cwd: { type: "string" },
          },
          required: ["approvalId", "nonce", "operation", "cwd"],
        },
      },
    ];
    // Backward-compatible aliases: legacy SpecWeft tool names stay listed and
    // callable while callers migrate to the made-in-zinjira.* names.
    const legacyAliases = tools.map((tool) => ({
      ...tool,
      name: `${LEGACY_TOOL_PREFIX}${tool.name.slice(TOOL_PREFIX.length)}`,
      description: `Legacy alias of ${tool.name}. ${tool.description}`,
    }));
    return [...tools, ...legacyAliases];
  }

  /** Dispatch an MCP tool call. */
  async callTool(name: string, args: unknown): Promise<McpToolResult> {
    const toolName = canonicalToolName(name);
    try {
      switch (toolName) {
        case "made-in-zinjira.create_task": {
          const { projectId, title, description, classification, priority } = args as {
            projectId: string;
            title: string;
            description: string;
            classification?: string;
            priority?: string;
          };
          const task = await this.taskManager.createTask({
            projectId,
            title,
            description,
            classification: (classification as any) ?? "small",
            priority: (priority as any) ?? "normal",
          });
          const queueEntry = await this.orchestrationStore?.getQueueEntry(task.id);
          return {
            ok: true,
            data: {
              taskId: task.id,
              status: task.status,
              queueStatus: queueEntry?.status,
              queueSequence: queueEntry?.sequence,
            },
          };
        }
        case "made-in-zinjira.get_task": {
          const { taskId } = args as { taskId: string };
          const task = this.taskManager.getTask(taskId);
          if (!task) return { ok: false, error: `Task ${taskId} not found` };
          return { ok: true, data: task };
        }
        case "made-in-zinjira.list_tasks": {
          const { status, projectId } = args as {
            status?: string;
            projectId?: string;
          };
          const tasks = this.taskManager.listTasks({ status, projectId });
          return { ok: true, data: tasks };
        }
        case "made-in-zinjira.transition_task": {
          const { taskId, nextStatus, ownerSessionId, lockToken } = args as {
            taskId: string;
            nextStatus: TaskImport["status"];
            ownerSessionId?: string;
            lockToken?: string;
          };
          const execution = ownerSessionId && lockToken ? { ownerSessionId, lockToken } : undefined;
          const result = await this.taskManager.transitionTask(taskId, nextStatus, execution);
          return result.ok ? { ok: true, data: result.task } : { ok: false, error: result.reason };
        }
        case "made-in-zinjira.queue.list": {
          if (!this.orchestrationStore) return { ok: false, error: "Persistent orchestration store is not configured" };
          const { projectId, status } = args as { projectId?: string; status?: QueueStatus };
          return { ok: true, data: await this.orchestrationStore.listQueue({ projectId, status }) };
        }
        case "made-in-zinjira.queue.claim_next": {
          if (!this.orchestrationStore) return { ok: false, error: "Persistent orchestration store is not configured" };
          const { projectId, ownerSessionId, leaseMs, waitMs } = args as {
            projectId: string; ownerSessionId: string; leaseMs?: number; waitMs?: number;
          };
          const waitUntil = Date.now() + Math.max(0, Math.min(waitMs ?? 0, 120_000));
          let claimed = await this.orchestrationStore.claimNext({
            projectId, ownerSessionId, ownerPid: process.pid, leaseMs, maxAutoResumeAttempts: 3,
          });
          while (!claimed && Date.now() < waitUntil) {
            const pending = await this.orchestrationStore.listQueue({ projectId, status: "queued" });
            // Stop waiting when nothing is claimable: every queued task is
            // either user-stopped or auto-resume-budget-exhausted.
            let claimable = false;
            for (const entry of pending) {
              if (entry.requestedBySessionId && await this.orchestrationStore.isAutoResumeSuppressed(entry.requestedBySessionId)) continue;
              if ((await this.orchestrationStore.getAutoResumeAttempts(entry.taskId)) >= 3) continue;
              claimable = true;
              break;
            }
            if (!claimable) break;
            await new Promise((resolve) => setTimeout(resolve, 500));
            claimed = await this.orchestrationStore.claimNext({
              projectId, ownerSessionId, ownerPid: process.pid, leaseMs, maxAutoResumeAttempts: 3,
            });
          }
          return {
            ok: true,
            data: claimed ?? {
              claimed: false,
              reason: waitMs ? "No queued task became claimable before the wait deadline" : "No queued task is available or the project is already locked",
            },
          };
        }
        case "made-in-zinjira.queue.heartbeat": {
          if (!this.orchestrationStore) return { ok: false, error: "Persistent orchestration store is not configured" };
          const input = args as { projectId: string; taskId: string; ownerSessionId: string; lockToken: string; leaseMs?: number };
          return { ok: true, data: await this.orchestrationStore.heartbeat(input) };
        }
        case "made-in-zinjira.queue.release": {
          if (!this.orchestrationStore) return { ok: false, error: "Persistent orchestration store is not configured" };
          const input = args as { projectId: string; taskId: string; ownerSessionId: string; lockToken: string; outcome: "completed" | "paused" | "queued" };
          if (input.outcome === "completed" && this.taskManager.getTask(input.taskId)) {
            const result = await this.taskManager.transitionTask(input.taskId, "COMPLETED", {
              ownerSessionId: input.ownerSessionId,
              lockToken: input.lockToken,
            });
            return result.ok ? { ok: true, data: result.task } : { ok: false, error: result.reason };
          }
          return { ok: true, data: await this.orchestrationStore.release(input) };
        }
        case "made-in-zinjira.queue.checkpoint": {
          if (!this.orchestrationStore) return { ok: false, error: "Persistent orchestration store is not configured" };
          const input = args as CheckpointInput & { ownerSessionId: string; lockToken: string };
          return { ok: true, data: await this.orchestrationStore.saveCheckpoint(input) };
        }
        case "made-in-zinjira.queue.prepare_model_switch": {
          if (!this.orchestrationStore) return { ok: false, error: "Persistent orchestration store is not configured" };
          const input = args as CheckpointInput & { ownerSessionId: string; lockToken: string };
          const checkpoint = await this.orchestrationStore.prepareModelSwitch(input);
          return {
            ok: true,
            data: {
              checkpoint,
              resumeInstruction: `Resume the same task ${checkpoint.taskId}. Do not start another task. First read this checkpoint, verify the current Git state and changed files, acknowledge checkpoint hash ${checkpoint.integritySha256} with made-in-zinjira.queue.resume_ack, then continue from: ${checkpoint.nextAction}`,
            },
          };
        }
        case "made-in-zinjira.queue.resume_ack": {
          if (!this.orchestrationStore) return { ok: false, error: "Persistent orchestration store is not configured" };
          const input = args as { projectId: string; taskId: string; ownerSessionId: string; lockToken: string; expectedCheckpointHash: string };
          return { ok: true, data: await this.orchestrationStore.acknowledgeResume(input) };
        }
        case "made-in-zinjira.dsh.status": {
          const { projectId } = args as { projectId?: string };
          const bridge = await this.getDshBridge();
          return { ok: true, data: await bridge.getStatus(projectId) };
        }
        case "made-in-zinjira.dsh.execute": {
          const input = args as {
            taskId: string; projectId: string; userRequest: string;
            allowedOperations?: string[]; forbiddenOperations?: string[];
            timeoutMs?: number; requireApprovalForWrites?: boolean;
            targetPath?: string; approvalId?: string; userId?: string;
          };
          const delegation: DshTaskDelegation = {
            openCodeTaskId: input.taskId,
            projectId: input.projectId,
            userRequest: input.userRequest,
            allowedOperations: input.allowedOperations ?? [],
            forbiddenOperations: input.forbiddenOperations ?? [],
            ...(input.timeoutMs !== undefined ? { timeoutMs: input.timeoutMs } : {}),
            ...(input.requireApprovalForWrites !== undefined ? { requireApprovalForWrites: input.requireApprovalForWrites } : {}),
            ...(input.targetPath ? { targetPath: input.targetPath } : {}),
            ...(input.approvalId ? { approvalId: input.approvalId } : {}),
            ...(input.userId ? { userId: input.userId } : {}),
          };
          const bridge = await this.getDshBridge();
          return { ok: true, data: await bridge.executeTask(delegation) };
        }
        case "made-in-zinjira.dsh.cancel": {
          const { taskId } = args as { taskId: string };
          const bridge = await this.getDshBridge();
          return { ok: true, data: { cancelled: bridge.cancelTask(taskId) } };
        }
        case "made-in-zinjira.dsh.get_result": {
          const { taskId } = args as { taskId: string };
          const bridge = await this.getDshBridge();
          return { ok: true, data: bridge.getResult(taskId) ?? { found: false } };
        }
        case "made-in-zinjira.queue.lock_status": {
          if (!this.orchestrationStore) return { ok: false, error: "Persistent orchestration store is not configured" };
          const { projectId } = args as { projectId: string };
          return { ok: true, data: await this.orchestrationStore.getLockStatus(projectId) ?? { locked: false } };
        }
        case "made-in-zinjira.queue.recover": {
          if (!this.orchestrationStore) return { ok: false, error: "Persistent orchestration store is not configured" };
          return { ok: true, data: await this.orchestrationStore.recoverExpiredLeases() };
        }
        case "made-in-zinjira.queue.requeue": {
          if (!this.orchestrationStore) return { ok: false, error: "Persistent orchestration store is not configured" };
          const { taskId, callerSessionId } = args as { taskId: string; callerSessionId?: string };
          const entry = await this.orchestrationStore.getQueueEntry(taskId);
          if (entry?.requestedBySessionId && callerSessionId && callerSessionId !== entry.requestedBySessionId) {
            return { ok: false, error: "queue.requeue callerSessionId must match the task's requesting session to revive user-stopped work" };
          }
          if (callerSessionId && callerSessionId === entry?.requestedBySessionId) {
            // The requesting session itself asks to revive its stopped task:
            // clear suppression and reset only this task's budgets.
            await this.orchestrationStore.clearAutoResumeSuppressionForTask(taskId);
          }
          return { ok: true, data: await this.orchestrationStore.requeuePaused(taskId) };
        }
        case "made-in-zinjira.queue.cancel_active": {
          if (!this.orchestrationStore) return { ok: false, error: "Persistent orchestration store is not configured" };
          const input = args as {
            projectId: string;
            taskId: string;
            ownerSessionId: string;
            lockToken: string;
          };
          if (this.taskManager.getTask(input.taskId)) {
            const cancelled = await this.taskManager.cancelActiveTask(input.taskId, {
              ownerSessionId: input.ownerSessionId,
              lockToken: input.lockToken,
            });
            return cancelled
              ? { ok: true, data: { taskId: input.taskId, status: "CANCELLED" } }
              : { ok: false, error: "Active task cancellation was rejected" };
          }
          return { ok: true, data: await this.orchestrationStore.cancelActiveTask(input) };
        }
        case "made-in-zinjira.cancel_task": {
          const { taskId, reason } = args as { taskId: string; reason?: string };
          const ok = await this.taskManager.cancelTask(taskId, reason);
          return { ok, ...(ok ? { data: { cancelled: true } } : { error: `Cannot cancel task ${taskId}` }) };
        }
        case "made-in-zinjira.list_approvals": {
          const { taskId } = args as { taskId?: string };
          const approvals = this.approvalManager.listPendingApprovals(taskId);
          return { ok: true, data: approvals };
        }
        case "made-in-zinjira.decide_approval": {
          const { approvalId, decision, decidedBy } = args as {
            approvalId: string;
            decision: "approved" | "denied";
            decidedBy: string;
          };
          const result = await this.approvalManager.decideApproval(approvalId, decision, decidedBy);
          if (!result.ok) return { ok: false, error: result.reason };
          return { ok: true, data: { approvalId, decision: result.record.decision } };
        }
        case "made-in-zinjira.probe_isolation": {
          const result = probeIsolation();
          return { ok: true, data: result };
        }
        // ---- Git read-only ----
        case "made-in-zinjira.git.status": {
          const { cwd } = args as { cwd: string };
          const result = await this.gitService.status(cwd);
          return { ok: result.exitCode === 0, data: { stdout: result.stdout, stderr: result.stderr, exitCode: result.exitCode }, error: result.exitCode !== 0 ? result.stderr : undefined };
        }
        case "made-in-zinjira.git.diff": {
          const { cwd } = args as { cwd: string };
          const result = await this.gitService.diff(cwd);
          return { ok: result.exitCode === 0, data: { stdout: result.stdout, stderr: result.stderr, exitCode: result.exitCode }, error: result.exitCode !== 0 ? result.stderr : undefined };
        }
        case "made-in-zinjira.git.log": {
          const { cwd } = args as { cwd: string };
          const result = await this.gitService.run("log", ["log", "--oneline", "-20"], cwd);
          return { ok: result.exitCode === 0, data: { stdout: result.stdout, stderr: result.stderr, exitCode: result.exitCode }, error: result.exitCode !== 0 ? result.stderr : undefined };
        }
        case "made-in-zinjira.git.branch": {
          const { cwd } = args as { cwd: string };
          const result = await this.gitService.run("branch", ["branch"], cwd);
          return { ok: result.exitCode === 0, data: { stdout: result.stdout, stderr: result.stderr, exitCode: result.exitCode }, error: result.exitCode !== 0 ? result.stderr : undefined };
        }
        // ---- Git write (approval-gated) ----
        case "made-in-zinjira.git.request_commit": {
          const { cwd, message, taskId, userId, sessionId } = args as {
            cwd: string;
            message: string;
            taskId: string;
            userId: string;
            sessionId: string;
          };
          const record = await this.approvalManager.createApproval({
            userId,
            sessionId,
            taskId,
            projectId: "default",
            agentSessionId: "mcp-session",
            policyVersion: "1.0",
            operation: "git.commit",
            target: cwd,
            arguments: ["-m", message],
            workingDirectory: cwd,
            purpose: `Commit changes: ${message}`,
            riskSummary: "Modifies Git history; requires explicit approval",
            ttlMs: 3600_000,
          });
          return { ok: true, data: { approvalId: record.id, nonce: record.nonce, decision: record.decision } };
        }
        case "made-in-zinjira.git.request_push": {
          const { cwd, remote, branch, taskId, userId, sessionId } = args as {
            cwd: string;
            remote: string;
            branch: string;
            taskId: string;
            userId: string;
            sessionId: string;
          };
          const record = await this.approvalManager.createApproval({
            userId,
            sessionId,
            taskId,
            projectId: "default",
            agentSessionId: "mcp-session",
            policyVersion: "1.0",
            operation: "git.push",
            target: `${remote}/${branch}`,
            arguments: [remote, branch],
            workingDirectory: cwd,
            purpose: `Push to ${remote}/${branch}`,
            riskSummary: "Modifies remote repository; requires explicit approval",
            ttlMs: 3600_000,
          });
          return { ok: true, data: { approvalId: record.id, nonce: record.nonce, decision: record.decision } };
        }
        case "made-in-zinjira.git.request_merge": {
          const { cwd, branch, taskId, userId, sessionId } = args as {
            cwd: string;
            branch: string;
            taskId: string;
            userId: string;
            sessionId: string;
          };
          const record = await this.approvalManager.createApproval({
            userId,
            sessionId,
            taskId,
            projectId: "default",
            agentSessionId: "mcp-session",
            policyVersion: "1.0",
            operation: "git.merge",
            target: branch,
            arguments: [branch],
            workingDirectory: cwd,
            purpose: `Merge branch: ${branch}`,
            riskSummary: "Modifies Git history; requires explicit approval",
            ttlMs: 3600_000,
          });
          return { ok: true, data: { approvalId: record.id, nonce: record.nonce, decision: record.decision } };
        }
        case "made-in-zinjira.git.execute": {
          const { approvalId, nonce, operation, cwd } = args as {
            approvalId: string;
            nonce: string;
            operation: "commit" | "push" | "merge";
            cwd: string;
          };
          const approval = this.approvalManager.getApproval(approvalId);
          if (!approval) return { ok: false, error: `Approval ${approvalId} not found` };

          const consumed = await this.approvalManager.consumeApproval(
            approvalId,
            nonce,
            {
              taskId: approval.taskId,
              projectId: approval.projectId,
              agentSessionId: approval.agentSessionId,
              operation: `git.${operation}`,
              target: approval.target,
              arguments: approval.arguments,
              workingDirectory: cwd,
              contentSha256: approval.contentSha256,
              expectedTargetState: approval.expectedTargetState,
              policyVersion: approval.policyVersion,
            },
          );
          if (!consumed.ok) return { ok: false, error: consumed.reason };

          const r = consumed.record;

          const gitArgs = [operation, ...(r.arguments as string[])];

          const result = await this.gitService.run(operation as any, gitArgs, cwd);
          return {
            ok: result.exitCode === 0,
            data: { stdout: result.stdout, stderr: result.stderr, exitCode: result.exitCode },
            error: result.exitCode !== 0 ? result.stderr : undefined,
          };
        }
        default:
          return { ok: false, error: `Unknown tool: ${name}` };
      }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
}
