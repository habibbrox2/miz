/**
 * SpecWeft OpenCode integration — MCP tool surface.
 *
 * Per docs/architecture/overview.md §55: "OpenCode MCP adapter only if it is the
 * cleanest documented integration; it must be part of SpecWeft, not MyDesktopMcpServer."
 *
 * Exposes SpecWeft operations as MCP tools so the user can manage workflows through
 * OpenCode Desktop. All protected operations (file writes, terminal commands, git
 * writes) require separate user approval through the approval brokers; this surface
 * only initiates, inspects, and decides approvals — it never bypasses them.
 */

import { TaskManager } from "../core/task-manager.js";
import { GitService } from "../core/git-service.js";
import { ApprovalManager } from "../security/approval-manager.js";
import { probeIsolation } from "../security/isolation-probe.js";

/** Wires the task + approval + git surface for MCP tool handlers. */
export interface IntegrationDeps {
  taskManager: TaskManager;
  gitService: GitService;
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
  private gitService: GitService;
  private approvalManager: ApprovalManager;

  constructor(deps: IntegrationDeps) {
    this.taskManager = deps.taskManager;
    this.gitService = deps.gitService;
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
      // ---- Git (read-only, no approval required) ----
      {
        name: "specweft.git.status",
        description: "Get the working tree status for a project (read-only).",
        inputSchema: {
          type: "object" as const,
          properties: { cwd: { type: "string" } },
          required: ["cwd"],
        },
      },
      {
        name: "specweft.git.diff",
        description: "Get the working tree diff for a project (read-only).",
        inputSchema: {
          type: "object" as const,
          properties: { cwd: { type: "string" } },
          required: ["cwd"],
        },
      },
      {
        name: "specweft.git.log",
        description: "Get the commit log for a project (read-only).",
        inputSchema: {
          type: "object" as const,
          properties: { cwd: { type: "string" } },
          required: ["cwd"],
        },
      },
      {
        name: "specweft.git.branch",
        description: "List branches for a project (read-only).",
        inputSchema: {
          type: "object" as const,
          properties: { cwd: { type: "string" } },
          required: ["cwd"],
        },
      },
      // ---- Git (write, requires separate explicit approval) ----
      {
        name: "specweft.git.request_commit",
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
        name: "specweft.git.request_push",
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
        name: "specweft.git.request_merge",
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
        name: "specweft.git.execute",
        description: "Execute an approved git operation (commit/push/merge). Consumes the approval nonce.",
        inputSchema: {
          type: "object" as const,
          properties: {
            approvalId: { type: "string" },
            nonce: { type: "string" },
            operation: { type: "string", enum: ["commit", "push", "merge"] },
            cwd: { type: "string" },
            extraArgs: { type: "array", items: { type: "string" } },
          },
          required: ["approvalId", "nonce", "operation", "cwd"],
        },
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
        // ---- Git read-only ----
        case "specweft.git.status": {
          const { cwd } = args as { cwd: string };
          const result = await this.gitService.status(cwd);
          return { ok: result.exitCode === 0, data: { stdout: result.stdout, stderr: result.stderr, exitCode: result.exitCode }, error: result.exitCode !== 0 ? result.stderr : undefined };
        }
        case "specweft.git.diff": {
          const { cwd } = args as { cwd: string };
          const result = await this.gitService.diff(cwd);
          return { ok: result.exitCode === 0, data: { stdout: result.stdout, stderr: result.stderr, exitCode: result.exitCode }, error: result.exitCode !== 0 ? result.stderr : undefined };
        }
        case "specweft.git.log": {
          const { cwd } = args as { cwd: string };
          const result = await this.gitService.run("log", ["log", "--oneline", "-20"], cwd);
          return { ok: result.exitCode === 0, data: { stdout: result.stdout, stderr: result.stderr, exitCode: result.exitCode }, error: result.exitCode !== 0 ? result.stderr : undefined };
        }
        case "specweft.git.branch": {
          const { cwd } = args as { cwd: string };
          const result = await this.gitService.run("branch", ["branch"], cwd);
          return { ok: result.exitCode === 0, data: { stdout: result.stdout, stderr: result.stderr, exitCode: result.exitCode }, error: result.exitCode !== 0 ? result.stderr : undefined };
        }
        // ---- Git write (approval-gated) ----
        case "specweft.git.request_commit": {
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
        case "specweft.git.request_push": {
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
        case "specweft.git.request_merge": {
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
        case "specweft.git.execute": {
          const { approvalId, nonce, operation, cwd, extraArgs } = args as {
            approvalId: string;
            nonce: string;
            operation: "commit" | "push" | "merge";
            cwd: string;
            extraArgs?: ReadonlyArray<string>;
          };
          const record = await this.approvalManager.consumeApproval(
            approvalId,
            nonce,
            {
              taskId: "",
              projectId: "",
              agentSessionId: "",
              operation: `git.${operation}`,
              target: cwd,
            },
          );
          if (!record.ok) return { ok: false, error: record.reason };

          const r = record.record;
          // Re-bind with actual record values.
          const binding = await this.approvalManager.consumeApproval(
            r.id,
            r.nonce,
            {
              taskId: r.taskId,
              projectId: r.projectId,
              agentSessionId: r.agentSessionId,
              operation: r.operation,
              target: r.target,
            },
          );
          if (!binding.ok) return { ok: false, error: binding.reason };

          let gitArgs: string[];
          if (operation === "commit") {
            gitArgs = ["commit", "-m", ...(r.arguments as string[])];
          } else if (operation === "push") {
            gitArgs = ["push", ...(r.arguments as string[])];
          } else {
            gitArgs = ["merge", ...(r.arguments as string[])];
          }
          if (extraArgs) gitArgs.push(...extraArgs);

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
