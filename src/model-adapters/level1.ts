/**
 * MIZ Model Adapter Level 1: Native Tool Calling.
 *
 * Provides native tool calling capability for models that support function calling /
 * tool use. Wraps protocol messages and handles provider-specific adaptation.
 *
 * Per docs/specifications/complete-mvp-implementation-master-instruction.md §6.B:
 * model provider compatibility and adapter design.
 *
 * This adapter does NOT:
 * - Execute any code or modify project files
 * - Bypass approval workflows
 * - Change execution mode from host-native
 *
 * All operations inherit the current user's OS permissions (host-native mode).
 */

import type { ApprovalClass } from "../security/approval-types.js";
// Types are defined locally in this module

/**
 * Model adapter level 1 base class.
 * Provider-specific adapters extend this class.
 */
export abstract class ModelAdapterLevel1 {
  /**
   * Detect whether the underlying model supports native tool calling.
   * Subclasses must implement provider-specific detection logic.
   */
  abstract canNativeToolCalling(): boolean;

  /**
   * Generate a tool call protocol message for the given tool and arguments.
   * @param tool - registered ApprovalClass tool name
   * @param arguments - tool-specific argument object
   * @param correlationId - optional correlation ID for tracking
   * @returns ToolCallMessage ready for model input
   */
  abstract generateToolCall(
    tool: ApprovalClass,
    args: any,
    correlationId?: string
  ): Promise<ToolCallMessage>;

  /**
   * Parse tool result output from model response.
   * @param output - raw model output text
   * @param expectedType - "success" | "failure" to guide parsing
   * @returns Parsed ToolResult or null on failure
   */
  abstract parseToolResult(
    output: string,
    expectedType: "success" | "failure"
  ): Promise<ToolResult | null>;

  /**
   * Validate tool arguments against the registered schema.
   * @param tool - registered ApprovalClass tool name
   * @param args - arguments provided by the model
   * @returns ValidationResult with errors and risk score
   */
  abstract validateArguments(
    tool: ApprovalClass,
    args: any
  ): Promise<{
    valid: boolean;
    errors: Array<{ field: string; reason: string }>;
    riskScore: number;
    approved: boolean;
  }>;

  /**
   * Get the list of tools supported by this provider.
   * @returns ReadonlyArray of ApprovalClass values
   */
  abstract getSupportedTools(): ReadonlyArray<ApprovalClass>;
}

/**
 * Provider-agnostic tool call message.
 * Serialized to JSON for model consumption.
 */
export interface ToolCallMessage {
  protocolVersion: string;
  actionId: string;
  type: "tool_call";
  tool: string;
  arguments: Record<string, any>;
  timestamp: string;
}

/**
 * Tool result message from model execution.
 */
export interface ToolResult {
  protocolVersion: string;
  actionId: string;
  type: "tool_result";
  tool: string;
  result: "success" | "failure";
  data?: any;
  error?: string;
  timestamp: string;
}

/**
 * Provider detection registry.
 * Maps provider identifiers to their adapter classes.
 */
export const ModelAdapterRegistry: Map<string, new () => ModelAdapterLevel1> = new Map();

/**
 * Register a provider adapter class.
 * @param providerId - unique provider identifier
 * @param adapterClass - ModelAdapterLevel1 subclass
 */
export function registerModelAdapter(
  providerId: string,
  adapterClass: new () => ModelAdapterLevel1
): void {
  ModelAdapterRegistry.set(providerId, adapterClass);
}

/**
 * Get the adapter for a given provider.
 * @param providerId - provider identifier (e.g., "opencode", "codex", "claude")
 * @returns ModelAdapterLevel1 instance or null
 */
export function getModelAdapter(providerId: string): ModelAdapterLevel1 | null {
  const AdapterClass = ModelAdapterRegistry.get(providerId);
  if (!AdapterClass) return null;
  return new AdapterClass();
}

/**
 * Default protocol version constant.
 */
export const DEFAULT_PROTOCOL_VERSION = "1.0";