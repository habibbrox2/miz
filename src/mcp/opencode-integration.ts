/**
 * SpecWeft OpenCode integration — MCP tool surface.
 *
 * Per docs/architecture/overview.md §55: "OpenCode MCP adapter only if it is the
 * cleanest documented integration; it must be part of SpecWeft, not MyDesktopMcpServer."
 *
 * Exposes SpecWeft operations as MCP tools so the user can manage workflows through
 * OpenCode Desktop. All protected operations (file writes, terminal commands) require
 * separate user approval through the approval brokers; this surface only initiates,
 * inspects, and decides approvals — it never bypasses them.
 */

import { TaskManager } from "../core/task-manager.js";
import { ApprovalManager } from "../security/approval-manager.js";
import { probeIsolation } from "../security/isolation-probe.js";

/** Wires the task + approval surface for MCP tool handlers. */
export interface IntegrationDeps {
  taskManager: TaskManager;
  approvalManager: ApprovalManager;
}

/** Result shape for MCP tool calls. */
export interface McpToolResult {
  readonly ok: boolean;
  readonly data?: unknown;
  readonly error?: string;
}

export class OpencodeIntegration {
  private taskManager: TaskManager;
  private approvalManager: ApprovalManager;

  constructor(deps: IntegrationDeps) {
    this.taskManager = deps.taskManager;
    this.approvalManager = deps.approvalManager;
  }

  /** All MCP tools exposed to OpenCode Desktop, with input schemas. */
  getTools() {
    return [
      {
        name: "specweft.create_task",
        description: "Create a new SpecWeft task in a project.",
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
        name: "specweft.get_task",
        description: "Get the status of a SpecWeft task.",
        inputSchema: {
          type: "object" as const,
          properties: { taskId: { type: "string" } },
          required: ["taskId"],
        },
      },
      {
        name: "specweft.list_tasks",
        description: "List SpecWeft tasks, optionally filtered by status or project.",
        inputSchema: {
          type: "object" as const,
          properties: {
            status: { type: "string" },
            projectId: { type: "string" },
          },
        },
      },
      {
        name: "specweft.cancel_task",
        description: "Cancel a running or pending SpecWeft task.",
        inputSchema: {
          type: "object" as const,
          properties: { taskId: { type: "string" }, reason: { type: "string" } },
          required: ["taskId"],
        },
      },
      {
        name: "specweft.list_approvals",
        description: "List pending approvals for a task (or all tasks if omitted).",
        inputSchema: {
          type: "object" as const,
          properties: { taskId: { type: "string" } },
        },
      },
      {
        name: "specweft.decide_approval",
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
        name: "specweft.probe_isolation",
        description: "Run the read-only Windows isolation capability probe.",
        inputSchema: { type: "object" as const, properties: {} },
      },
    ];
  }

  /** Dispatch an MCP tool call. */
  async callTool(name: string, args: unknown): Promise<McpToolResult> {
    try {
      switch (name) {
        case "specweft.create_task": {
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
          return { ok: true, data: { taskId: task.id, status: task.status } };
        }
        case "specweft.get_task": {
          const { taskId } = args as { taskId: string };
          const task = this.taskManager.getTask(taskId);
          if (!task) return { ok: false, error: `Task ${taskId} not found` };
          return { ok: true, data: task };
        }
        case "specweft.list_tasks": {
          const { status, projectId } = args as {
            status?: string;
            projectId?: string;
          };
          const tasks = this.taskManager.listTasks({ status, projectId });
          return { ok: true, data: tasks };
        }
        case "specweft.cancel_task": {
          const { taskId, reason } = args as { taskId: string; reason?: string };
          const ok = await this.taskManager.cancelTask(taskId, reason);
          return { ok, ...(ok ? { data: { cancelled: true } } : { error: `Cannot cancel task ${taskId}` }) };
        }
        case "specweft.list_approvals": {
          const { taskId } = args as { taskId?: string };
          const approvals = this.approvalManager.listPendingApprovals(taskId);
          return { ok: true, data: approvals };
        }
        case "specweft.decide_approval": {
          const { approvalId, decision, decidedBy } = args as {
            approvalId: string;
            decision: "approved" | "denied";
            decidedBy: string;
          };
          const result = await this.approvalManager.decideApproval(approvalId, decision, decidedBy);
          if (!result.ok) return { ok: false, error: result.reason };
          return { ok: true, data: { approvalId, decision: result.record.decision } };
        }
        case "specweft.probe_isolation": {
          const result = probeIsolation();
          return { ok: true, data: result };
        }
        default:
          return { ok: false, error: `Unknown tool: ${name}` };
      }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
}
