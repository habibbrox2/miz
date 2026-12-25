import { describe, expect, it } from "vitest";
import type { ApprovalClass } from "../src/security/approval-types.js";
import {
  MIZ_ACTION_DELIMITER,
  ModelAdapterLevel3Base,
  generateTextPromptWithMIZAction,
  getModelAdapterLevel3,
  parseMIZAction,
  parseModelOutput,
  protocolMessageToMIZAction,
  registerModelAdapterLevel3,
} from "../src/model-adapters/level3.js";

class MockLevel3Adapter extends ModelAdapterLevel3Base {
  canTextOnly(): boolean { return true; }
  generateTextPrompt(): string { return "test prompt"; }
  parseModelOutput(text: string) { return parseModelOutput(text); }
  getSupportedTools(): ReadonlyArray<ApprovalClass> { return ["file.write"]; }
}

describe("Model Adapter Level 3", () => {
  it("recognizes a structured tool-call action block", () => {
    const input = generateTextPromptWithMIZAction("file.write", { target: "F:/workspace/a.txt", candidateContent: "ok" });
    const wrapper = parseMIZAction(input);
    expect(wrapper.isValid).toBe(true);
    expect(wrapper.messageType).toBe("tool_call");
    const message = parseModelOutput(input);
    expect(message?.type).toBe("tool_call");
    if (message && "tool" in message) expect(message.tool).toBe("file.write");
  });

  it("rejects missing, malformed and text-only approval claims", () => {
    expect(parseMIZAction("plain text").isValid).toBe(false);
    expect(parseModelOutput('<MIZ_ACTION>{"tool":</MIZ_ACTION>')).toBeNull();
    expect(parseModelOutput("<MIZ_ACTION>approved</MIZ_ACTION>")).toBeNull();
  });

  it("round-trips complete protocol messages and redacts sensitive values", () => {
    const prompt = generateTextPromptWithMIZAction("network.egress", {
      hostname: "example.com",
      protocol: "https",
      authorization: "Bearer never-leak-this",
    });
    expect(prompt).not.toContain("never-leak-this");
    const parsed = parseModelOutput(prompt);
    expect(parsed?.type).toBe("tool_call");
    if (parsed && "tool" in parsed) {
      const roundTrip = parseModelOutput(protocolMessageToMIZAction(parsed));
      expect(roundTrip?.type).toBe("tool_call");
    }
  });

  it("generates delimited prompts and registers text-only adapters", () => {
    const prompt = generateTextPromptWithMIZAction("file.write", {
      target: "F:/workspace/a.txt",
      candidateContent: "ok",
    });
    expect(prompt).toContain(MIZ_ACTION_DELIMITER);
    expect(prompt).toContain('"candidateContent"');

    registerModelAdapterLevel3("mock-l3", MockLevel3Adapter);
    expect(getModelAdapterLevel3("mock-l3")).toBeInstanceOf(MockLevel3Adapter);
  });
});
