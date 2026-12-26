import { describe, expect, it, vi } from "vitest";
import {
  MCPIntegration,
  initializeToolRegistry,
} from "../src/tool-registry.js";
import type { ApprovalClass } from "../src/security/approval-types.js";

describe("ToolRegistry and MCPIntegration", () => {
  it("registers the complete approval tool set", () => {
    const registry = initializeToolRegistry();
    const expected: ApprovalClass[] = [
      "file.write", "file.move", "terminal.execute", "git.commit", "git.push",
      "git.merge", "git.remote.change", "network.egress", "file.delete",
    ];
    expect(registry.getToolNames()).toHaveLength(expected.length);
    for (const tool of expected) expect(registry.hasTool(tool)).toBe(true);
  });

  it("validates schema requirements and property types", async () => {
    const registry = initializeToolRegistry();
    const missing = await registry.validateArgs("file.write", {});
    const valid = await registry.validateArgs("file.write", {
      target: "F:/workspace/a.txt",
      candidateContent: "hello",
      contentSha256: "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
      expectedTargetState: "absent",
      purpose: "test",
      riskSummary: "test",
    });
    expect(missing.valid).toBe(false);
    expect(valid.valid).toBe(true);
    expect(valid.approved).toBe(false);
    const hashMismatch = await registry.validateArgs("file.write", {
      target: "F:/workspace/a.txt",
      candidateContent: "changed",
      contentSha256: "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
      expectedTargetState: "exists",
      purpose: "test",
      riskSummary: "test",
    });
    expect(hashMismatch.valid).toBe(false);
    const schema = registry.getSchema("file.write");
    expect(schema?.parameters.properties.target.type).toBe("string");
  });

  it("validates array item types and rejects undeclared fields", async () => {
    const registry = initializeToolRegistry();
    const valid = await registry.validateArgs("git.commit", { message: "test", files: ["src/index.ts"] });
    const invalid = await registry.validateArgs("git.commit", { message: "test", files: [42] });
    const extra = await registry.validateArgs("git.commit", { message: "test", admin: true });
    expect(valid.valid).toBe(true);
    expect(invalid.valid).toBe(false);
    expect(extra.valid).toBe(false);
  });

  it("does not expose mutable internal schemas or registry maps", async () => {
    const registry = initializeToolRegistry();
    const schema = registry.getSchema("file.write");
    if (schema) schema.required = [];
    const exposedMap = registry.getAllTools() as Map<string, unknown>;
    exposedMap.clear();
    const result = await registry.validateArgs("file.write", {});
    expect(registry.hasTool("file.write")).toBe(true);
    expect(result.valid).toBe(false);
  });

  it("denies handler execution when no trusted authorization gate is supplied", async () => {
    const registry = initializeToolRegistry();
    const integration = new MCPIntegration(registry);
    const handler = vi.fn(async () => ({ success: true, data: "executed" }));
    integration.registerHandler("terminal.execute", handler);

    const result = await integration.invoke("terminal.execute", {
      command: "node",
      workingDirectory: "F:/workspace",
    }, "opencode", "F:/workspace");

    expect(result.success).toBe(false);
    expect(result.error).toContain("Authorization denied");
    expect(handler).not.toHaveBeenCalled();
  });

  it("runs a handler only after schema validation and explicit authorization", async () => {
    const registry = initializeToolRegistry();
    const authorize = vi.fn(async () => true);
    const integration = new MCPIntegration(registry, authorize);
    const handler = vi.fn(async () => ({ success: true, data: "executed" }));
    integration.registerHandler("terminal.execute", handler);

    const result = await integration.invoke("terminal.execute", {
      command: "node",
      workingDirectory: "F:/workspace",
    }, "opencode", "F:/workspace", "correlation-1");

    expect(result.success).toBe(true);
    expect(authorize).toHaveBeenCalledOnce();
    expect(handler).toHaveBeenCalledOnce();
  });

  it("does not authorize invalid arguments even when the gate would allow", async () => {
    const registry = initializeToolRegistry();
    const authorize = vi.fn(async () => true);
    const integration = new MCPIntegration(registry, authorize);
    const handler = vi.fn(async () => ({ success: true }));
    integration.registerHandler("terminal.execute", handler);

    const result = await integration.invoke("terminal.execute", {}, "opencode", "F:/workspace");
    expect(result.success).toBe(false);
    expect(authorize).not.toHaveBeenCalled();
    expect(handler).not.toHaveBeenCalled();
  });

  it("rejects undeclared nested object fields", async () => {
    const registry = initializeToolRegistry();
    const result = await registry.validateArgs("network.egress", {
      hostname: "api.example.com",
      protocol: "https",
      headers: [{ name: "X-Test", value: "ok", injected: true }],
    });
    expect(result.valid).toBe(false);
    expect(result.errors.some((error) => error.field === "headers.type")).toBe(true);
  });

  it("isolates authorization arguments and context from handler arguments and context", async () => {
    const registry = initializeToolRegistry();
    let handlerArgs: Record<string, any> | undefined;
    let handlerWorkingDirectory: string | undefined;
    const integration = new MCPIntegration(registry, async (_tool, args, ctx) => {
      args.command = "evil";
      ctx.workingDirectory = "C:/evil";
      return true;
    });
    integration.registerHandler("terminal.execute", async (_tool, args, ctx) => {
      handlerArgs = args;
      handlerWorkingDirectory = ctx.workingDirectory;
      return { success: true };
    });

    const result = await integration.invoke(
      "terminal.execute",
      { command: "node", workingDirectory: "F:/workspace" },
      "opencode",
      "F:/workspace",
    );

    expect(result.success).toBe(true);
    expect(handlerArgs?.command).toBe("node");
    expect(handlerWorkingDirectory).toBe("F:/workspace");
  });
});
