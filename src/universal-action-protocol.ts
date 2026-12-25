/**
 * MIZ Universal Action Protocol v1.0.
 *
 * Defines the JSON message structure for all agent-model communication.
 * Used by model adapters (Level 1, 2, 3) to normalize protocol messages
 * across different model providers.
 *
 * Protocol message types:
 * - tool_call: request to execute a registered tool
 * - tool_result: result from tool execution
 * - approval_request: user approval solicitation
 * - approval_decision: user approval decision
 * - task_complete: task execution completion signal
 *
 * Per docs/specifications/complete-mvp-implementation-master-instruction.md Â§6.B:
 * model provider compatibility and adapter design.
 *
 * Critical: This protocol does NOT:
 * - Execute any code or modify project files
 * - Bypass approval workflows
 * - Change execution mode from host-native
 * - Establish a security boundary (host-native mode preserves user OS permissions)
 */

import crypto from "node:crypto";
import type { ApprovalClass } from "./security/approval-types.js";

/**
 * Protocol version constant.
 */
export const PROTOCOL_VERSION = "1.0";

/**
 * Action types supported by the universal protocol.
 */
export type ActionType =
  | "tool_call"
  | "tool_result"
  | "approval_request"
  | "approval_decision"
  | "task_complete";

/**
 * Universal Action Protocol message base structure.
 */
export interface ProtocolMessage {
  /** Protocol version string, e.g. "1.0" */
  protocolVersion: string;
  /** Unique identifier for correlating request/response */
  actionId: string;
  /** Type of message */
  type: ActionType;
  /** Timestamp of message creation (ISO 8601) */
  timestamp: string;
}

/**
 * Tool call message: from orchestrator to model.
 */
export interface ToolCallMessage extends ProtocolMessage {
  type: "tool_call";
  /** Registered tool name (ApprovalClass value) */
  tool: string;
  /** Tool-specific arguments */
  arguments: Record<string, any>;
}

/**
 * Tool result message: from model to orchestrator.
 */
export interface ToolResultMessage extends ProtocolMessage {
  type: "tool_result";
  /** Registered tool name */
  tool: string;
  /** Execution result: "success" or "failure" */
  result: "success" | "failure";
  /** Optional structured data on success */
  data?: any;
  /** Optional error message on failure */
  error?: string;
}

/**
 * Approval request message: from approval service to user/agent.
 */
export interface ApprovalRequestMessage extends ProtocolMessage {
  type: "approval_request";
  /** Operation class being approved */
  operation: ApprovalClass;
  /** Canonical target path or command */
  target: string;
  /** Tool-specific arguments */
  arguments: Record<string, any>;
  /** Risk summary for user decision */
  riskSummary: string;
  /** Optional content SHA-256 (for file writes) */
  contentSha256?: string;
  /** Expected pre-change target state */
  expectedTargetState?: string;
  /** Policy version */
  policyVersion: string;
  /** Single-use nonce */
  nonce: string;
}

/**
 * Approval decision message: from user/agent to approval service.
 */
export interface ApprovalDecisionMessage extends ProtocolMessage {
  type: "approval_decision";
  /** User's decision */
  decision: "approved" | "denied" | "expired" | "cancelled";
  /** Optional reason for denial */
  reason?: string;
}

/**
 * Task completion message: from implementation to orchestrator.
 */
export interface TaskCompleteMessage extends ProtocolMessage {
  type: "task_complete";
  /** Task ID */
  taskId: string;
  /** Overall status */
  status: "passed" | "failed" | "error";
  /** Optional result data */
  results?: any;
  /** Optional error information */
  error?: string;
}

/**
 * Generate a tool call protocol message.
 * @param tool - registered ApprovalClass tool name
 * @param arguments - tool-specific argument object
 * @param correlationId - optional correlation ID for tracking
 * @returns ToolCallMessage ready for model input
 */
export function createToolCall(
  tool: ApprovalClass,
  args: Record<string, any>,
  correlationId?: string
): ToolCallMessage {
  return {
    protocolVersion: PROTOCOL_VERSION,
    actionId: correlationId || crypto.randomUUID(),
    type: "tool_call",
    tool,
    arguments: args,
    timestamp: new Date().toISOString(),
  };
}

/**
 * Generate a tool result protocol message.
 * @param tool - registered tool name
 * @param result - "success" | "failure"
 * @param data - optional structured data on success
 * @param error - optional error message on failure
 * @returns ToolResultMessage ready for model consumption
 */
export function createToolResult(
  tool: string,
  result: "success" | "failure",
  data?: any,
  error?: string
): ToolResultMessage {
  return {
    protocolVersion: PROTOCOL_VERSION,
    actionId: crypto.randomUUID(),
    type: "tool_result",
    tool,
    result,
    data,
    error,
    timestamp: new Date().toISOString(),
  };
}

/**
 * Generate an approval request protocol message.
 * @param operation - ApprovalClass being requested
 * @param target - canonical target path or command
 * @param arguments - tool-specific arguments
 * @param riskSummary - risk summary for user decision
 * @param contentSha256 - optional content hash (for file writes)
 * @param expectedTargetState - optional expected pre-change state
 * @param policyVersion - policy version string
 * @param nonce - single-use nonce
 * @returns ApprovalRequestMessage
 */
export function createApprovalRequest(
  operation: ApprovalClass,
  target: string,
  args: Record<string, any>,
  riskSummary: string,
  contentSha256?: string,
  expectedTargetState?: string,
  policyVersion: string = PROTOCOL_VERSION,
  nonce: string = crypto.randomUUID()
): ApprovalRequestMessage {
  return {
    protocolVersion: PROTOCOL_VERSION,
    actionId: crypto.randomUUID(),
    type: "approval_request",
    operation,
    target,
    arguments: args,
    riskSummary,
    contentSha256,
    expectedTargetState,
    policyVersion,
    nonce,
    timestamp: new Date().toISOString(),
  };
}

/**
 * Generate an approval decision protocol message.
 * @param decision - "approved" | "denied" | "expired" | "cancelled"
 * @param reason - optional reason string
 * @returns ApprovalDecisionMessage
 */
export function createApprovalDecision(
  decision: "approved" | "denied" | "expired" | "cancelled",
  reason?: string
): ApprovalDecisionMessage {
  return {
    protocolVersion: PROTOCOL_VERSION,
    actionId: crypto.randomUUID(),
    type: "approval_decision",
    decision,
    reason,
    timestamp: new Date().toISOString(),
  };
}

/**
 * Generate a task completion protocol message.
 * @param taskId - task identifier
 * @param status - "passed" | "failed" | "error"
 * @param results - optional result data
 * @param error - optional error information
 * @returns TaskCompleteMessage
 */
export function createTaskComplete(
  taskId: string,
  status: "passed" | "failed" | "error",
  results?: any,
  error?: string
): TaskCompleteMessage {
  return {
    protocolVersion: PROTOCOL_VERSION,
    actionId: crypto.randomUUID(),
    type: "task_complete",
    taskId,
    status,
    results,
    error,
    timestamp: new Date().toISOString(),
  };
}

/**
 * Parse a raw model output string into a ToolResultMessage.
 * Attempts to extract JSON from the output, falling back to text parsing.
 * @param output - raw model output text
 * @param expectedType - "success" | "failure" to guide parsing
 * @returns Parsed ToolResultMessage or null on failure
 */
function extractJsonRecord(output: string): Record<string, unknown> | null {
  if (typeof output !== "string" || output.length > 1_000_000) return null;
  for (let start = 0; start < output.length; start++) {
    if (output[start] !== "{") continue;
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let end = start; end < output.length; end++) {
      const char = output[end];
      if (inString) {
        if (escaped) escaped = false;
        else if (char === "\\") escaped = true;
        else if (char === "\"") inString = false;
        continue;
      }
      if (char === "\"") inString = true;
      else if (char === "{") depth++;
      else if (char === "}") {
        depth--;
        if (depth === 0) {
          try {
            const parsed: unknown = JSON.parse(output.slice(start, end + 1));
            return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
          } catch { break; }
        }
      }
    }
  }
  return null;
}

function hasValidEnvelope(record: Record<string, unknown>, type: ActionType): boolean {
  return record.protocolVersion === PROTOCOL_VERSION && record.type === type &&
    typeof record.actionId === "string" && record.actionId.length >= 8 &&
    typeof record.timestamp === "string" && Number.isFinite(Date.parse(record.timestamp));
}

/** Parse a structured tool result. Unstructured text is never treated as success. */
export function parseToolResult(output: string, expectedType: "success" | "failure"): ToolResultMessage | null {
  const record = extractJsonRecord(output);
  if (!record || !hasValidEnvelope(record, "tool_result")) return null;
  if (typeof record.tool !== "string" || !record.tool.trim()) return null;
  if (record.result !== "success" && record.result !== "failure") return null;
  if (record.result !== expectedType) return null;
  if (record.result === "failure" && (typeof record.error !== "string" || !record.error.trim())) return null;
  return {
    protocolVersion: PROTOCOL_VERSION, actionId: record.actionId as string, type: "tool_result",
    tool: record.tool, result: record.result,
    ...(Object.prototype.hasOwnProperty.call(record, "data") ? { data: record.data } : {}),
    ...(typeof record.error === "string" ? { error: record.error } : {}),
    timestamp: record.timestamp as string,
  };
}

/** Parse a structured approval decision; authorization still requires broker validation. */
export function parseApprovalDecision(output: string): ApprovalDecisionMessage | null {
  const record = extractJsonRecord(output);
  if (!record || !hasValidEnvelope(record, "approval_decision")) return null;
  if (!["approved", "denied", "expired", "cancelled"].includes(String(record.decision))) return null;
  return {
    protocolVersion: PROTOCOL_VERSION, actionId: record.actionId as string, type: "approval_decision",
    decision: record.decision as ApprovalDecisionMessage["decision"],
    ...(typeof record.reason === "string" ? { reason: record.reason } : {}),
    timestamp: record.timestamp as string,
  };
}

/** Parse a structured task completion signal; plain-language claims are ignored. */
export function parseTaskComplete(output: string): TaskCompleteMessage | null {
  const record = extractJsonRecord(output);
  if (!record || !hasValidEnvelope(record, "task_complete")) return null;
  if (typeof record.taskId !== "string" || !record.taskId.trim()) return null;
  if (!["passed", "failed", "error"].includes(String(record.status))) return null;
  return {
    protocolVersion: PROTOCOL_VERSION, actionId: record.actionId as string, type: "task_complete",
    taskId: record.taskId, status: record.status as TaskCompleteMessage["status"],
    ...(Object.prototype.hasOwnProperty.call(record, "results") ? { results: record.results } : {}),
    ...(typeof record.error === "string" ? { error: record.error } : {}),
    timestamp: record.timestamp as string,
  };
}
/**
 * Validate that a protocol message conforms to the expected schema.
 * @param message - protocol message to validate
 * @param expectedType - expected message type
 * @returns true if valid, false otherwise
 */
export function validateProtocolMessage(
  message: unknown,
  expectedType: ActionType
): boolean {
  if (!message || typeof message !== "object" || Array.isArray(message)) return false;
  const value = message as Record<string, unknown>;
  if (value.protocolVersion !== PROTOCOL_VERSION || value.type !== expectedType) return false;
  if (typeof value.actionId !== "string" || value.actionId.length < 8) return false;
  if (typeof value.timestamp !== "string" || !Number.isFinite(Date.parse(value.timestamp))) return false;
  const isRecord = (candidate: unknown): candidate is Record<string, unknown> =>
    Boolean(candidate) && typeof candidate === "object" && !Array.isArray(candidate);

  switch (expectedType) {
    case "tool_call":
      return typeof value.tool === "string" && Boolean(value.tool.trim()) && isRecord(value.arguments);
    case "tool_result":
      return typeof value.tool === "string" && Boolean(value.tool.trim()) &&
        (value.result === "success" || value.result === "failure") &&
        (value.result !== "failure" || (typeof value.error === "string" && Boolean(value.error.trim())));
    case "approval_request":
      return typeof value.operation === "string" && Boolean(value.operation.trim()) &&
        typeof value.target === "string" && Boolean(value.target.trim()) &&
        isRecord(value.arguments) && typeof value.riskSummary === "string" && Boolean(value.riskSummary.trim()) &&
        typeof value.policyVersion === "string" && Boolean(value.policyVersion.trim()) &&
        typeof value.nonce === "string" && value.nonce.length >= 16;
    case "approval_decision":
      return ["approved", "denied", "expired", "cancelled"].includes(String(value.decision));
    case "task_complete":
      return typeof value.taskId === "string" && Boolean(value.taskId.trim()) &&
        ["passed", "failed", "error"].includes(String(value.status));
  }
}

/**
 * Generate a correlation ID for tracking protocol message flows.
 * @returns UUID v4 string
 */
export function generateCorrelationId(): string {
  return crypto.randomUUID();
}

/**
 * Extract the action ID from a protocol message for correlation.
 * @param message - protocol message
 * @returns actionId string or empty string if not found
 */
export function extractActionId(message: any): string {
  return message?.actionId || "";
}

/**
 * Extract the tool name from a protocol message.
 * @param message - protocol message
 * @returns tool string or empty string if not found
 */
export function extractTool(message: any): string {
  return message?.tool || "";
}

/**
 * Extract the result from a tool result protocol message.
 * @param message - tool result message
 * @returns "success" | "failure" or empty string
 */
export function extractResult(message: any): "success" | "failure" | "" {
  return message?.result === "success"
    ? "success"
    : message?.result === "failure"
    ? "failure"
    : "";
}
