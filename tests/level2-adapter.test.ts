import { describe, expect, it } from "vitest";
import type { ApprovalClass } from "../src/security/approval-types.js";
import {
  ModelAdapterLevel2,
  createJsonToolCallPrompt,
  getModelAdapterLevel2,
  handleCrUDResult,
  parseJsonModeOutput,
  registerModelAdapterLevel2,
  validateJsonOutput,
} from "../src/model-adapters/level2.js";

class MockLevel2Adapter extends ModelAdapterLevel2 {
  canJsonMode(): boolean { return true; }
  async generateJsonPrompt(tool: ApprovalClass, args: Record<string, any>): Promise<string> {
    return createJsonToolCallPrompt(tool, args).prompt;
  }
  async parseStructuredOutput(output: string): Promise<{ success: boolean; data?: any; error?: string } | null> {
    return parseJsonModeOutput(output);
  }
  async validateOutput(tool: ApprovalClass, args: Record<string, any>, output: string) {
    return validateJsonOutput(tool, args, output);
  }
  async handleCrUDOutput(tool: ApprovalClass, output: { success: boolean; data?: any; error?: string }) {
    return handleCrUDResult(tool, output);
  }
  getSupportedTools(): ReadonlyArray<ApprovalClass> { return ["file.write", "terminal.execute"]; }
}

describe("Model Adapter Level 2", () => {
  it("creates JSON-mode prompts", () => {
    const prompt = createJsonToolCallPrompt("file.write", { target: "F:/workspace/a.txt" });
    expect(prompt.operation).toBe("tool_call");
    expect(prompt.tool).toBe("file.write");
    expect(prompt.prompt).toContain("Write content to a file");
  });

  it("parses structured JSON and rejects malformed output", () => {
    expect(parseJsonModeOutput('{"success":true,"data":{"ok":true}}')).toEqual({ success: true, data: { ok: true } });
    expect(parseJsonModeOutput("not-json")).toBeNull();
  });

  it("validates required write hashes and never turns model output into approval", async () => {
    const invalidArgs = await validateJsonOutput("file.write", {
      target: "F:/workspace/a.txt",
      candidateContent: "safe",
      purpose: "test",
      riskSummary: "test",
    }, '{"success":true,"data":{"ok":true}}');
    expect(invalidArgs.valid).toBe(false);
    expect(invalidArgs.approved).toBe(false);

    const validArgs = await validateJsonOutput("file.write", {
      target: "F:/workspace/a.txt",
      candidateContent: "hello",
      contentSha256: "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
      expectedTargetState: "absent",
      purpose: "test",
      riskSummary: "test",
    }, '{"success":true,"data":{"ok":true}}');
    expect(validArgs.valid).toBe(true);
    expect(validArgs.approved).toBe(false);
  });

  it("redacts secrets from JSON-mode prompt payloads", () => {
    const prompt = createJsonToolCallPrompt("network.egress", {
      hostname: "example.com",
      protocol: "https",
      authorization: "Bearer do-not-send",
      headers: [{ name: "Authorization", value: "Bearer do-not-send" }],
    });
    expect(JSON.stringify(prompt)).not.toContain("do-not-send");
    expect(prompt.arguments.authorization).toBe("[REDACTED]");
  });

  it("maps CRUD outcomes and registers provider adapters", async () => {
    const success = await handleCrUDResult("file.delete", { success: true, data: { removed: true } }, true);
    const failure = await handleCrUDResult("terminal.execute", { success: false, error: "blocked" }, true);
    const untrusted = await handleCrUDResult("file.delete", { success: true, data: { removed: true } });
    expect(success.status).toBe("success");
    expect(success.action).toBe("delete");
    expect(failure.status).toBe("failure");
    expect(failure.error).toBe("blocked");
    expect(untrusted.status).toBe("failure");
    expect(untrusted.error).toContain("broker-verified");

    registerModelAdapterLevel2("mock-l2", MockLevel2Adapter);
    expect(getModelAdapterLevel2("mock-l2")).toBeInstanceOf(MockLevel2Adapter);
  });
});
