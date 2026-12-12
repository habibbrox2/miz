#!/usr/bin/env node
/**
 * SpecWeft MCP server — stdio transport for OpenCode Desktop integration.
 *
 * Each stdio client gets its own process, but all processes share a durable
 * SQL metadata database and a separately locked task-orchestration state file.
 * This server is part of SpecWeft, NOT MyDesktopMcpServer.
 */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  ListToolsRequestSchema,
  CallToolRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { dirname, join } from "node:path";
import { SqlPersistence } from "../core/persistence.js";
import { EventHandler } from "../core/event-handler.js";
import { TaskManager } from "../core/task-manager.js";
import { GitService } from "../core/git-service.js";
import { TaskOrchestrationStore, defaultOrchestrationStatePath } from "../core/task-orchestration-store.js";
import { ApprovalManager } from "../security/approval-manager.js";
import { OpencodeIntegration } from "./opencode-integration.js";

async function main() {
  const orchestrationStatePath = defaultOrchestrationStatePath();
  const persistence = new SqlPersistence({
    dbPath: join(dirname(orchestrationStatePath), "specweft.db"),
  });
  await persistence.init();

  const orchestrationStore = new TaskOrchestrationStore({
    statePath: orchestrationStatePath,
  });
  await orchestrationStore.recoverExpiredLeases();

  const events = new EventHandler();
  const taskManager = new TaskManager({
    persistence,
    events,
    orchestrationStore,
  });

  // Reconcile non-terminal SQL tasks with the persistent queue. Interrupted
  // implementation/verification tasks are paused, never silently restarted.
  const queueEntries = await orchestrationStore.listQueue();
  const queuedIds = new Set(queueEntries.map((entry) => entry.taskId));
  for (const task of taskManager.listTasks()) {
    if (["COMPLETED", "FAILED", "CANCELLED"].includes(task.status)) continue;
    if (queuedIds.has(task.id)) continue;
    const interrupted = ["IMPLEMENTING", "VERIFYING", "REVIEW_PENDING"].includes(task.status);
    await orchestrationStore.enqueue({
      taskId: task.id,
      projectId: task.projectId,
      title: task.title,
      description: task.description,
      status: interrupted ? "paused" : "queued",
    });
  }

  const gitService = new GitService();
  const approvalManager = new ApprovalManager({
    persistence,
    policyVersion: "1.0",
    defaultTtlMs: 3600_000,
  });
  const integration = new OpencodeIntegration({
    taskManager,
    gitService,
    approvalManager,
    orchestrationStore,
  });

  const server = new Server(
    { name: "specweft", version: "0.2.0" },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: integration.getTools(),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    const result = await integration.callTool(name as string, args ?? {});
    if (result.ok) {
      return {
        content: [{ type: "text", text: JSON.stringify(result.data, null, 2) }],
      };
    }
    return {
      isError: true,
      content: [{ type: "text", text: result.error ?? "Unknown error" }],
    };
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("SpecWeft MCP server failed:", err);
  process.exit(1);
});
