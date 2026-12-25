/**
 * MIZ Model Adapter Level 3: Text-Only Model.
 *
 * Provides text-only model communication with `<MIZ_ACTION>...</MIZ_ACTION>`
 * delimiters for model outputs that cannot produce structured JSON.
 * Parses action directives from plain text and converts them to protocol messages.
 *
 * Per docs/specifications/complete-mvp-implementation-master-instruction.md Â§6.B:
 * model provider compatibility and adapter design.
 *
 * This adapter does NOT:
 * - Execute any code or modify project files
 * - Bypass approval workflows
 * - Change execution mode from host-native
 *
 * All operations inherit the current user's OS permissions (host-native mode).
 */

import crypto from "node:crypto";
import type { ApprovalClass } from "../security/approval-types.js";
import { createToolCall, validateProtocolMessage } from "../universal-action-protocol.js";
import type { ActionType, ProtocolMessage } from "../universal-action-protocol.js";

/**
 * MIZ Action delimiter for text-only model communication.
 * Models that cannot output structured JSON use this format to convey
 * tool calls, approval requests, and task completion signals.
 */
export const MIZ_ACTION_DELIMITER = "<MIZ_ACTION>";

/**
 * Action delimiter wrapper for model output.
 * Models output text containing exactly one `<MIZ_ACTION>...</MIZ_ACTION>` block.
 */
export interface MIZActionWrapper {
  /** The raw text content before the MIZ_ACTION delimiter */
  preamble: string;
  /** The action block content between delimiters */
  actionBlock: string;
  /** The raw text content after the MIZ_ACTION delimiter */
  postamble: string;
  /** Whether the action block was successfully parsed */
  isValid: boolean;
  /** Parsed protocol message type */
  messageType:
    | "tool_call"
    | "tool_result"
    | "approval_request"
    | "approval_decision"
    | "task_complete"
    | "unknown";
}

/**
 * Parse a MIZ_ACTION wrapper from model output text.
 * Extracts the `<MIZ_ACTION>...</MIZ_ACTION>` block and attempts
 * to identify the message type and structure.
 * @param text - raw model output text
 * @returns MIZActionWrapper with parsed information
 */
export function parseMIZAction(
  text: string
): MIZActionWrapper {
  if (typeof text !== "string" || text.length > 1_000_000) {
    return { preamble: "", actionBlock: "", postamble: "", isValid: false, messageType: "unknown" };
  }
  const openTag = MIZ_ACTION_DELIMITER;
  const closeTag = MIZ_ACTION_DELIMITER.replace("<", "</");

  const openIdx = text.indexOf(openTag);
  const closeIdx = openIdx >= 0 ? text.indexOf(closeTag, openIdx + openTag.length) : -1;

  let preamble = "";
  let actionBlock = "";
  let postamble = "";
  let isValid = false;
  let messageType: "tool_call" | "tool_result" | "approval_request" | "approval_decision" | "task_complete" | "unknown" = "unknown";

  if (openIdx >= 0 && closeIdx > openIdx) {
    preamble = text.substring(0, openIdx);
    actionBlock = text.substring(openIdx + openTag.length, closeIdx);
    postamble = text.substring(closeIdx + closeTag.length);

    isValid = true;

    // Classify structured JSON by its schema, never by loose text matching.
    try {
      const payload: unknown = JSON.parse(actionBlock.trim());
      if (payload && typeof payload === "object" && !Array.isArray(payload)) {
        const value = payload as Record<string, unknown>;
        if (typeof value.tool === "string" && value.arguments && typeof value.arguments === "object") {
          messageType = "tool_call";
        } else if (
          typeof value.operation === "string" &&
          typeof value.target === "string" &&
          value.arguments && typeof value.arguments === "object"
        ) {
          messageType = "approval_request";
        } else if (
          value.type === "approval_decision" &&
          ["approved", "denied", "expired", "cancelled"].includes(String(value.decision))
        ) {
          messageType = "approval_decision";
        } else if (
          value.type === "task_complete" &&
          ["passed", "failed", "error"].includes(String(value.status))
        ) {
          messageType = "task_complete";
        } else if (
          value.type === "tool_result" &&
          ["success", "failure"].includes(String(value.result))
        ) {
          messageType = "tool_result";
        }
      }
    } catch {
      messageType = "unknown";
    }  } else {
    // No MIZ_ACTION delimiters found
    // Treat entire text as preamble, no action
    preamble = text;
    actionBlock = "";
    postamble = "";
    isValid = false;
    messageType = "unknown";
  }

  return {
    preamble,
    actionBlock,
    postamble,
    isValid,
    messageType,
  };
}

/**
 * Convert a MIZ_ACTION wrapper into a protocol message.
 * Attempts to identify the message type and extract structured data
 * from the action block text.
 * @param wrapper - MIZActionWrapper from parseMIZAction
 * @returns ProtocolMessage or null if conversion fails
 */
export function mIZActionToProtocolMessage(wrapper: MIZActionWrapper): ProtocolMessage | null {
  if (!wrapper.isValid || wrapper.messageType === "unknown") return null;
  let parsed: unknown;
  try { parsed = JSON.parse(wrapper.actionBlock.trim()); } catch { return null; }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const message = parsed as Record<string, unknown>;
  const allowedTypes: ActionType[] = ["tool_call", "tool_result", "approval_request", "approval_decision", "task_complete"];
  if (!allowedTypes.includes(message.type as ActionType)) return null;
  const type = message.type as ActionType;
  if (type !== wrapper.messageType || !validateProtocolMessage(message, type)) return null;
  return message as unknown as ProtocolMessage;
}
/**
 * Generate a text prompt with MIZ_ACTION delimiter for a tool call.
 * @param tool - registered ApprovalClass tool name
 * @param arguments - tool-specific argument object
 * @returns Text prompt with <MIZ_ACTION>...</MIZ_ACTION> delimiter
 */
export function generateTextPromptWithMIZAction(
  tool: ApprovalClass,
  args: Record<string, any>
): string {
  const safeArgs = redactMIZValue(args) as Record<string, any>;
  const message = createToolCall(tool, safeArgs);
  const actionJson = JSON.stringify(message);
  const instructions = generateTextInstructions(tool);
  const closeTag = MIZ_ACTION_DELIMITER.replace("<", "</");
  return `${MIZ_ACTION_DELIMITER}\n${actionJson}\n${closeTag}\n${instructions}`;
}

/**
 * Generate human-readable text instructions for the model.
 * @param tool - registered ApprovalClass tool name
 * @param arguments - tool arguments
 * @returns Human-readable instruction text
 */
function generateTextInstructions(
  tool: ApprovalClass
): string {
  const toolInstructions: Record<ApprovalClass, string> = {
    "file.write":
      "Prepare the specified file content with its SHA-256 and expected target state. Do not execute the write; execution requires broker validation and explicit approval.",
    "file.move":
      "Prepare a move request with source and destination state hashes. Do not execute the move; execution requires broker validation and explicit approval.",
    "terminal.execute":
      "Describe one exact executable and argument vector. Do not execute commands; execution requires policy checks and explicit approval.",
    "git.commit":
      "Prepare a commit request with an explicit file list. Do not commit; broker policy and explicit approval are required.",
    "git.push":
      "Prepare a push request for the named remote and branch. Do not push; explicit approval and branch governance checks are required.",
    "git.merge":
      "Prepare a merge request. Do not merge; explicit approval and protected-branch checks are required.",
    "git.remote.change":
      "Prepare a remote-change request. Do not alter remotes; explicit approval and destination validation are required.",
    "network.egress":
      "Prepare a request only for an allowlisted hostname and protocol. Do not send network traffic; policy and explicit approval are required.",
    "file.delete":
      "Prepare a deletion request with the expected target SHA-256. Never bypass broker validation or explicit approval.",
  };

  return toolInstructions[tool] || "Please perform the requested operation correctly.";
}

/**
 * Parse model output that uses `<MIZ_ACTION>...</MIZ_ACTION>` delimiters
 * and convert it to a protocol message.
 * @param modelOutput - raw model output text
 * @returns ProtocolMessage or null if parsing fails
 */
export function parseModelOutput(
  modelOutput: string
): ProtocolMessage | null {
  // Step 1: Parse MIZ_ACTION wrapper
  const wrapper = parseMIZAction(modelOutput);

  // Step 2: Convert to protocol message
  return mIZActionToProtocolMessage(wrapper);
}

/**
 * Convert a protocol message back to MIZ_ACTION format for model output.
 * Useful for round-tripping messages through text-only models.
 * @param message - ProtocolMessage to convert
 * @returns Text output with <MIZ_ACTION>...</MIZ_ACTION> delimiter
 */
const MIZ_SENSITIVE_FIELD = /(?:api[_-]?key|token|secret|password|authorization|cookie|credential|private[_-]?key)/i;

function redactMIZValue(value: unknown, fieldName = ""): unknown {
  if (MIZ_SENSITIVE_FIELD.test(fieldName)) return "[REDACTED]";
  if (Array.isArray(value)) return value.map((item) => redactMIZValue(item));
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const headerName = typeof record.name === "string" ? record.name : "";
    return Object.fromEntries(Object.entries(record).map(([key, nested]) => [
      key,
      key === "value" && /authorization|cookie|token|secret/i.test(headerName)
        ? "[REDACTED]"
        : redactMIZValue(nested, key),
    ]));
  }
  return value;
}

export function protocolMessageToMIZAction(
  message: ProtocolMessage
): string {
  const safeMessage = redactMIZValue(message) as ProtocolMessage;
  const actionJson = JSON.stringify(safeMessage);

  // Determine the type-specific formatting
  const messageType = message.type;

  let header: string;
  let footer: string;

  switch (messageType) {
    case "tool_call":
      header = MIZ_ACTION_DELIMITER;
      footer = MIZ_ACTION_DELIMITER.replace("<", "</");
      // Add tool-specific context
      const context = generateTextInstructions((message as any).tool);
      return `${header}\n${actionJson}\n${footer}\n${context}`;

    case "tool_result":
      header = MIZ_ACTION_DELIMITER;
      footer = MIZ_ACTION_DELIMITER.replace("<", "</");
      const resultContext =
        (message as any).result === "success"
          ? "The operation completed successfully."
          : (message as any).error
          ? `The operation failed: ${(message as any).error}`
          : "The operation completed.";
      return `${header}\n${actionJson}\n${footer}\n${resultContext}`;

    case "approval_request":
      header = MIZ_ACTION_DELIMITER;
      footer = MIZ_ACTION_DELIMITER.replace("<", "</");
      const approvalContext =
        "Please review and approve the requested operation. Consider the risk summary provided.";
      return `${header}\n${actionJson}\n${footer}\n${approvalContext}`;

    case "approval_decision":
      header = MIZ_ACTION_DELIMITER;
      footer = MIZ_ACTION_DELIMITER.replace("<", "</");
      const decisionText =
        (message as any).decision === "approved"
          ? "The operation has been approved."
          : (message as any).decision === "denied"
          ? "The operation has been denied."
          : (message as any).decision === "expired"
          ? "The approval has expired."
          : "The operation has been cancelled.";
      return `${header}\n${actionJson}\n${footer}\n${decisionText}`;

    case "task_complete":
      header = MIZ_ACTION_DELIMITER;
      footer = MIZ_ACTION_DELIMITER.replace("<", "</");
      const statusText =
        (message as any).status === "passed"
          ? "The task has completed successfully."
          : (message as any).status === "failed"
          ? "The task has failed."
          : "The task has completed with errors.";
      return `${header}\n${actionJson}\n${footer}\n${statusText}`;

    default:
      header = MIZ_ACTION_DELIMITER;
      footer = MIZ_ACTION_DELIMITER.replace("<", "</");
      return `${header}\n${actionJson}\n${footer}\n`;
  }
}

/**
 * Example: Text prompt for file.write with MIZ_ACTION delimiter.
 */
const exampleTextFileContent = JSON.stringify({ apiEndpoints: ["api.example.com"] }, null, 2);
export const exampleFileWriteTextPrompt = generateTextPromptWithMIZAction(
  "file.write" as ApprovalClass,
  {
    target: "C:/projects/myproject/config.json",
    candidateContent: exampleTextFileContent,
    contentSha256: crypto.createHash("sha256").update(exampleTextFileContent, "utf8").digest("hex"),
    expectedTargetState: "absent",
    purpose: "Initialize project configuration",
    riskSummary: "Write config file with API endpoints",
  }
);

/**
 * Example: Text prompt for terminal.execute with MIZ_ACTION delimiter.
 */
export const exampleTerminalExecuteTextPrompt = generateTextPromptWithMIZAction(
  "terminal.execute" as ApprovalClass,
  {
    command: "ls",
    workingDirectory: "C:/projects/myproject",
    arguments: ["-la", "/projects/myproject"],
  }
);

/**
 * Example: Text prompt for git.commit with MIZ_ACTION delimiter.
 */
export const exampleGitCommitTextPrompt = generateTextPromptWithMIZAction(
  "git.commit" as ApprovalClass,
  {
    message: "feat: add config file with project settings",
    files: ["config.json"],
    allowEmpty: false,
  }
);

/**
 * Example: Text prompt for network.egress with MIZ_ACTION delimiter.
 */
export const exampleNetworkEgressTextPrompt = generateTextPromptWithMIZAction(
  "network.egress" as ApprovalClass,
  {
    hostname: "api.example.com",
    protocol: "https",
    port: 443,
    headers: [
      { name: "Authorization", value: "Bearer secret-token" },
    ],
    body: JSON.stringify({ action: "fetchData" }),
  }
);

/**
 * Example: Text prompt for file.delete with MIZ_ACTION delimiter.
 */
export const exampleFileDeleteTextPrompt = generateTextPromptWithMIZAction(
  "file.delete" as ApprovalClass,
  {
    target: "C:/projects/myproject/tmp/logs.txt",
    force: true,
  }
);

/**
 * Level 3 model adapter registry.
 * Maps provider identifiers to their Level 3 adapter classes.
 */
export const ModelAdapterLevel3Registry: Map<
  string,
  new () => ModelAdapterLevel3Base
> = new Map();

/**
 * Register a Level 3 adapter class for a provider.
 * @param providerId - unique provider identifier
 * @param adapterClass - ModelAdapterLevel3 subclass
 */
export function registerModelAdapterLevel3(
  providerId: string,
  adapterClass: new () => ModelAdapterLevel3Base
): void {
  ModelAdapterLevel3Registry.set(providerId, adapterClass);
}

/**
 * Get the Level 3 adapter for a given provider.
 * @param providerId - provider identifier (e.g., "opencode", "codex", "claude")
 * @returns ModelAdapterLevel3 instance or null
 */
export function getModelAdapterLevel3(providerId: string): ModelAdapterLevel3Base | null {
  const AdapterClass = ModelAdapterLevel3Registry.get(providerId);
  if (!AdapterClass) return null;
  return new AdapterClass();
}

/**
 * Base class for Level 3 model adapters.
 * Provider-specific adapters extend this class for text-only support.
 */
export abstract class ModelAdapterLevel3Base {
  /**
   * Detect whether the underlying model supports text-only output with MIZ_ACTION delimiters.
   */
  abstract canTextOnly(): boolean;

  /**
   * Generate a text prompt with MIZ_ACTION delimiters for the given tool and arguments.
   */
  abstract generateTextPrompt(): string;

  /**
   * Parse model output using MIZ_ACTION delimiters and convert to protocol message.
   */
  abstract parseModelOutput(text: string): ProtocolMessage | null;

  /**
   * Get the list of tools supported by this provider in text-only mode.
   */
  abstract getSupportedTools(): ReadonlyArray<ApprovalClass>;
}
