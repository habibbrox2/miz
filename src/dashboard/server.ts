#!/usr/bin/env node
/**
 * Made in Zinjira approval dashboard server — loopback-only HTTP UI.
 *
 * Run with: node dist/dashboard/server.js
 *
 * Binds to 127.0.0.1 only. Never exposes to the public network.
 * Per docs/architecture/security-model.md §7.F.
 */

import { DashboardApp } from "./app.js";
import { InMemorySessionStore } from "./auth.js";
import { ApprovalManager } from "../security/approval-manager.js";
import { SqlPersistence } from "../core/persistence.js";

async function main() {
  const persistence = new SqlPersistence();
  await persistence.init();

  const approvalManager = new ApprovalManager({
    persistence,
    policyVersion: "1.0",
    defaultTtlMs: 3600_000,
  });

  const sessionStore = new InMemorySessionStore();

  const app = new DashboardApp({
    approvalManager,
    sessionStore,
    host: "127.0.0.1",
    port: 0,
  });

  const port = await app.start();
  console.log(`Made in Zinjira approval dashboard listening on http://127.0.0.1:${port}`);
  console.log("Press Ctrl+C to stop");

  // Graceful shutdown
  process.on("SIGINT", () => {
    console.log("\nShutting down dashboard...");
    app.stop();
    persistence.close();
    process.exit(0);
  });
  process.on("SIGTERM", () => {
    app.stop();
    persistence.close();
    process.exit(0);
  });
}

main().catch((err) => {
  console.error("Dashboard server failed:", err);
  process.exit(1);
});
