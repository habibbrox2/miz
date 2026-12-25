#!/usr/bin/env node
/**
 * MIZ MCP server — stdio transport for OpenCode Desktop integration.
 *
 * Each stdio client gets its own process, but all processes share a durable
 * SQL metadata database and a separately locked task-orchestration state file.
 */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  ListToolsRequestSchema,
  CallToolRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { SqlPersistence } from "../core/persistence.js";
import { EventHandler } from "../core/event-handler.js";
import { TaskManager } from "../core/task-manager.js";
import { GitService } from "../core/git-service.js";
import {
  TaskOrchestrationStore,
  defaultOrchestrationStatePath,
  defaultPersistenceDbPath,
} from "../core/task-orchestration-store.js";
import path from "node:path";
import { ApprovalManager } from "../security/approval-manager.js";
import { OpencodeIntegration } from "./opencode-integration.js";
import {
  createProductionMcpSecurityRuntime,
  extractMcpRuntimeContext,
} from "./uab-runtime.js";

async function main() {
  const orchestrationStatePath = defaultOrchestrationStatePath();
  const persistence = new SqlPersistence({
    dbPath: defaultPersistenceDbPath(orchestrationStatePath),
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

  const auditLogPath =
    process.env.MIZ_AUDIT_LOG_PATH ||
    path.join(path.dirname(orchestrationStatePath), "audit", "audit.jsonl");
  const securityRuntime = createProductionMcpSecurityRuntime({
    auditLogPath,
    approvalManager,
    policyVersion: "1.0",
    identity: {
      providerId: process.env.MIZ_IDENTITY_PROVIDER_ID || "miz-local",
      issuer: process.env.MIZ_IDENTITY_ISSUER || "miz-local",
      name: "MIZ Identity",
      clientId: process.env.MIZ_IDENTITY_CLIENT_ID || undefined,
      secret: process.env.MIZ_IDENTITY_TOKEN_SECRET || undefined,
    },
    requireIdentityToken:
      process.env.MIZ_REQUIRE_IDENTITY_TOKEN === "1" ||
      process.env.MIZ_REQUIRE_IDENTITY_TOKEN === "true",
    localPrincipalId: process.env.MIZ_LOCAL_PRINCIPAL_ID || "local-user",
  });

  const server = new Server(
    { name: "miz", version: "0.3.0" },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: integration.getTools(),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    const toolArgs = (args ?? {}) as Record<string, unknown>;
    const result = await securityRuntime.runToolCall({
      name: name as string,
      args: toolArgs,
      context: extractMcpRuntimeContext(request.params, toolArgs),
      dispatch: () => integration.callTool(name as string, args ?? {}),
    });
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
  console.error("MIZ MCP server failed:", err);
  process.exit(1);
});
