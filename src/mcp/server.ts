#!/usr/bin/env node
/**
 * SpecWeft MCP server — stdio transport for OpenCode Desktop integration.
 *
 * Run with: node dist/mcp/server.js
 * Configured in OpenCode Desktop's MCP settings as a local stdio server.
 *
 * This server is part of SpecWeft, NOT MyDesktopMcpServer.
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
import { ApprovalManager } from "../security/approval-manager.js";
import { OpencodeIntegration } from "./opencode-integration.js";

async function main() {
  const persistence = new SqlPersistence();
  await persistence.init();

  const events = new EventHandler();
  const taskManager = new TaskManager({ persistence, events });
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
  });

  const server = new Server(
    { name: "specweft", version: "0.1.0" },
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
