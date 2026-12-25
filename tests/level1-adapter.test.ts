import { describe, expect, it } from "vitest";
import {
  PROTOCOL_VERSION,
  createApprovalDecision,
  createTaskComplete,
  createToolCall,
  createToolResult,
  extractActionId,
  extractResult,
  extractTool,
  generateCorrelationId,
  parseApprovalDecision,
  parseTaskComplete,
  parseToolResult,
  validateProtocolMessage,
} from "../src/universal-action-protocol.js";

describe("Universal Action Protocol", () => {
  it("creates correlated tool-call messages", () => {
    const message = createToolCall("file.write", { target: "F:/workspace/a.txt" }, "corr-1");
    expect(message.protocolVersion).toBe(PROTOCOL_VERSION);
    expect(message.actionId).toBe("corr-1");
    expect(message.type).toBe("tool_call");
    expect(message.tool).toBe("file.write");
  });

  it("creates tool-result and task-completion messages", () => {
    expect(createToolResult("file.write", "success").result).toBe("success");
    const task = createTaskComplete("task-1", "passed");
    expect(task.taskId).toBe("task-1");
    expect(task.status).toBe("passed");
  });

  it("parses structured tool results and approval decisions", () => {
    const tool = parseToolResult(
      '{"protocolVersion":"1.0","actionId":"action-001","type":"tool_result","tool":"file.write","result":"success","data":{"ok":true},"timestamp":"2026-01-01T00:00:00.000Z"}',
      "success",
    );
    const approval = parseApprovalDecision(JSON.stringify(createApprovalDecision("denied")));
    expect(tool?.tool).toBe("file.write");
    expect(tool?.data).toEqual({ ok: true });
    expect(approval?.decision).toBe("denied");
    expect(parseToolResult("the operation was successful", "success")).toBeNull();
    expect(parseApprovalDecision("I do not approve this request")).toBeNull();
  });

  it("rejects unknown or incomplete message envelopes", () => {
    expect(validateProtocolMessage(createToolCall("file.write", { target: "F:/workspace/a.txt" }), "tool_call")).toBe(true);
    expect(validateProtocolMessage({ protocolVersion: "0", actionId: "action-001", type: "tool_call", timestamp: new Date().toISOString(), tool: "file.write", arguments: {} }, "tool_call")).toBe(false);
  });

  it("extracts correlation fields and generates unique IDs", () => {
    const message = createToolCall("terminal.execute", { command: "node" });
    expect(extractActionId(message)).toBe(message.actionId);
    expect(extractTool(message)).toBe("terminal.execute");
    expect(extractResult({ result: "success" })).toBe("success");
    expect(generateCorrelationId()).not.toBe(generateCorrelationId());
    expect(createApprovalDecision("denied").decision).toBe("denied");
    expect(parseTaskComplete(JSON.stringify(createTaskComplete("task-2", "passed")))?.status).toBe("passed");
    expect(parseTaskComplete("the task is completed")?.status).toBeUndefined();
  });
});
