/**
 * MIZ Tool Registry with Schema Normalization.
 *
 * Central registry for all registered tools (ApprovalClass values) with
 * normalized JSON Schemas. Provides schema lookup, validation, and
 * argument validation infrastructure for the universal action protocol.
 *
 * Per docs/specifications/complete-mvp-implementation-master-instruction.md §6.B:
 * model provider compatibility and adapter design.
 *
 * Critical: This registry does NOT:
 * - Execute any code or modify project files
 * - Bypass approval workflows
 * - Change execution mode from host-native
 */

import crypto from "node:crypto";
import type { ApprovalClass } from "./security/approval-types.js";

/**
 * Normalized tool schema structure.
 */
export interface NormalizedToolSchema {
  /** Canonical tool name (matches ApprovalClass) */
  tool: string;
  /** Protocol version */
  version?: string;
  /** JSON Schema parameters */
  parameters: {
    type: "object";
    properties: Record<string, NormalizedProperty>;
  };
  /** Required property names */
  required?: string[];
  /** Side effect classification */
  side_effects:
    | "read"
    | "write"
    | "execute"
    | "network"
    | "none";
  /** Risk level classification */
  risk_level: "low" | "medium" | "high";
}

export interface NormalizedProperty {
  /** JSON Schema type */
  type: "string" | "number" | "integer" | "boolean" | "array" | "object" | "null";
  /** Human-readable description */
  description?: string;
  /** Array item schema (for array types) */
  items?: NormalizedProperty;
  /** Nested properties (for object types) */
  properties?: Record<string, NormalizedProperty>;
  required?: string[];
  /** Default value */
  default?: any;
}

/** Runtime type guard for the normalized JSON-schema subset used by MIZ tools. */
export function matchesNormalizedType(value: unknown, schema: NormalizedProperty): boolean {
  switch (schema.type) {
    case "string": return typeof value === "string";
    case "number": return typeof value === "number" && Number.isFinite(value);
    case "integer": return typeof value === "number" && Number.isSafeInteger(value);
    case "boolean": return typeof value === "boolean";
    case "null": return value === null;
    case "array":
      return Array.isArray(value) && (!schema.items || value.every((item) => matchesNormalizedType(item, schema.items!)));
    case "object": {
      if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
      const prototype = Object.getPrototypeOf(value);
      if (prototype !== Object.prototype && prototype !== null) return false;
      const record = value as Record<string, unknown>;
      if (schema.required?.some((key) => !Object.prototype.hasOwnProperty.call(record, key))) return false;
      const properties = schema.properties ?? {};
      // Reject undeclared nested fields when the schema declares its properties.
      if (schema.properties && Object.keys(record).some((key) => !Object.prototype.hasOwnProperty.call(properties, key))) return false;
      return Object.entries(properties).every(([key, property]) =>
        !Object.prototype.hasOwnProperty.call(record, key) || matchesNormalizedType(record[key], property)
      );
    }
  }
}

/**
 * Tool registry class implementing the full registry interface.
 */
export class ToolRegistry {
  private schemas: Map<ApprovalClass, NormalizedToolSchema> = new Map();

  /**
   * Register a tool schema with the registry.
   * @param tool - registered ApprovalClass tool name
   * @param schema - normalized tool schema
   * @throws {Error} if tool already registered
   */
  register(tool: ApprovalClass, schema: NormalizedToolSchema): void {
    if (!schema || typeof schema.tool !== "string" || schema.tool.toLowerCase() !== tool.toLowerCase()) throw new Error(`Schema tool name must match registered tool ${tool}`);
    if (this.schemas.has(tool)) throw new Error(`Tool ${tool} already registered in tool registry`);
    this.schemas.set(tool, structuredClone({ ...schema, tool }));
  }

  /**
   * Get the normalized schema for a registered tool.
   * @param tool - ApprovalClass tool name
   * @returns NormalizedToolSchema or null if not registered
   */
  getSchema(tool: ApprovalClass): NormalizedToolSchema | null {
    const schema = this.schemas.get(tool);
    return schema ? structuredClone(schema) : null;
  }

  /**
   * Get all registered tools with their schemas.
   * @returns ReadonlyMap of ApprovalClass to NormalizedToolSchema
   */
  getAllTools(): ReadonlyMap<ApprovalClass, NormalizedToolSchema> {
    return new Map(Array.from(this.schemas, ([tool, schema]) => [tool, structuredClone(schema)]));
  }

  /**
   * Normalize an arbitrary schema object into the canonical format.
   * @param schema - arbitrary schema to normalize
   * @returns NormalizedToolSchema in canonical format
   */
  normalize(schema: any): NormalizedToolSchema {
    const normalized: NormalizedToolSchema = {
      tool: schema.tool || "",
      version: schema.version,
      parameters: {
        type: "object",
        properties: {},
      },
      side_effects: "none",
      risk_level: "low",
    };

    // Copy required fields if present
    const required = schema.required ?? schema.parameters?.required;
    if (Array.isArray(required)) normalized.required = required.filter((key: unknown): key is string => typeof key === "string");

    // Normalize side_effects
    if (schema.side_effects) {
      const se = schema.side_effects.toLowerCase();
      if (
        se === "read" ||
        se === "write" ||
        se === "execute" ||
        se === "network" ||
        se === "none"
      ) {
        normalized.side_effects = se as any;
      }
    }

    // Normalize risk_level
    if (schema.risk_level) {
      const rl = schema.risk_level.toLowerCase();
      if (rl === "low" || rl === "medium" || rl === "high") {
        normalized.risk_level = rl as any;
      }
    }

    // Normalize nested JSON-schema properties without dropping array/object contracts.
    const normalizeProperty = (property: any): NormalizedProperty => {
      const supportedTypes = ["string", "number", "integer", "boolean", "array", "object", "null"];
      const rawType = String(property?.type ?? "string").toLowerCase();
      const type = (supportedTypes.includes(rawType) ? rawType : "string") as NormalizedProperty["type"];
      const result: NormalizedProperty = {
        type,
        ...(typeof property?.description === "string" ? { description: property.description } : {}),
      };
      if (type === "array" && property?.items && typeof property.items === "object") {
        result.items = normalizeProperty(property.items);
      }
      if (type === "object" && property?.properties && typeof property.properties === "object") {
        result.properties = Object.fromEntries(
          Object.entries(property.properties).map(([key, value]) => [key, normalizeProperty(value)]),
        );
      }
      if (Array.isArray(property?.required)) result.required = property.required.filter((key: unknown): key is string => typeof key === "string");
      return result;
    };

    const sourceProperties = schema.parameters?.properties ?? schema.properties;
    if (sourceProperties && typeof sourceProperties === "object") {
      normalized.parameters.properties = Object.fromEntries(
        Object.entries(sourceProperties).map(([key, property]) => [key, normalizeProperty(property)]),
      );
    }

    return normalized;
  }

  /**
   * Validate arguments against the registered schema for a given tool.
   * @param tool - ApprovalClass tool name
   * @param args - arguments object to validate
   * @returns ValidationResult with errors and risk score
   */
  async validateArgs(
    tool: ApprovalClass,
    args: any
  ): Promise<{
    valid: boolean;
    errors: Array<{ field: string; reason: string }>;
    riskScore: number;
    approved: boolean;
  }> {
    const schema = this.getSchema(tool);
    if (!args || typeof args !== "object" || Array.isArray(args) || (Object.getPrototypeOf(args) !== Object.prototype && Object.getPrototypeOf(args) !== null)) {
      return { valid: false, errors: [{ field: "arguments", reason: "Arguments must be a JSON object" }], riskScore: 100, approved: false };
    }
    if (!schema) {
      return {
        valid: false,
        errors: [{ field: "tool", reason: `Unknown tool: ${tool}` }],
        riskScore: 100,
        approved: false,
      };
    }

    const errors: Array<{ field: string; reason: string }> = [];

    // 1. Validate required fields
    if (schema.required && Array.isArray(schema.required)) {
      for (const req of schema.required) {
        if (!Object.prototype.hasOwnProperty.call(args, req)) {
          errors.push({
            field: req,
            reason: `Required field "${req}" missing`,
          });
        }
      }
    }

    // 2. Validate property types recursively (including arrays, integers and objects).
    const properties = schema.parameters?.properties || {};
    const allowedKeys = new Set(Object.keys(properties));
    for (const key of Object.keys(args)) {
      if (!allowedKeys.has(key)) errors.push({ field: key, reason: `Unexpected argument field "${key}"` });
    }
    for (const [key, prop] of Object.entries(properties)) {
      if (Object.prototype.hasOwnProperty.call(args, key) && !matchesNormalizedType(args[key], prop)) {
        errors.push({
          field: `${key}.type`,
          reason: `Value does not match the declared ${prop.type} schema for field "${key}"`,
        });
      }
    }

    // Bind file mutations to explicit content/state hashes before any broker can consider approval.
    const isSha256 = (value: unknown): value is string => typeof value === "string" && /^sha256:[a-f0-9]{64}$/i.test(value);
    if (tool === "file.write") {
      if (typeof args.candidateContent === "string" && typeof args.contentSha256 === "string") {
        const actualHash = crypto.createHash("sha256").update(args.candidateContent, "utf8").digest("hex");
        if (actualHash !== args.contentSha256.toLowerCase()) errors.push({ field: "contentSha256", reason: "Candidate content SHA-256 does not match" });
      }
      if (args.expectedTargetState !== "absent" && !isSha256(args.expectedTargetState)) errors.push({ field: "expectedTargetState", reason: "Expected target state must be absent or sha256:<64 hex>" });
    } else if (tool === "file.move") {
      if (args.expectedTargetState !== "absent" && !isSha256(args.expectedTargetState)) errors.push({ field: "expectedTargetState", reason: "Expected destination state must be absent or sha256:<64 hex>" });
      if (!isSha256(args.expectedSourceState)) errors.push({ field: "expectedSourceState", reason: "Expected source state must be sha256:<64 hex>" });
    } else if (tool === "file.delete" && !isSha256(args.expectedTargetState)) {
      errors.push({ field: "expectedTargetState", reason: "Deletion requires an expected sha256:<64 hex> state" });
    }

    // 3. Risk scoring
    const riskScore = errors.length > 0 ? 80 : 20;
    const valid = errors.length === 0;

    return {
      valid,
      errors,
      riskScore,
      approved: false,
    };
  }

  /**
   * Get all tool names currently registered.
   * @returns ReadonlyArray of ApprovalClass values
   */
  getToolNames(): ReadonlyArray<ApprovalClass> {
    return Array.from(this.schemas.keys());
  }

  /**
   * Check whether a tool is registered.
   * @param tool - ApprovalClass to check
   * @returns true if the tool is registered
   */
  hasTool(tool: ApprovalClass): boolean {
    return this.schemas.has(tool);
  }
}

/**
 * Default tool schemas registered at initialization.
 * These cover all ApprovalClass values defined in task-types.ts.
 */
const defaultSchemas: Array<{
  tool: ApprovalClass;
  schema: NormalizedToolSchema;
}> = [
  // file.write - requires contentSha256 and expectedTargetState in approval
  {
    tool: "file.write" as ApprovalClass,
    schema: {
      tool: "file.write",
      parameters: {
        type: "object",
        properties: {
          target: {
            type: "string",
            description: "Canonical absolute target path",
          },
          candidateContent: {
            type: "string",
            description: "Candidate file content for write operation",
          },
          contentSha256: {
            type: "string",
            description: "SHA-256 hex digest of candidateContent",
          },
          expectedTargetState: {
            type: "string",
            description:
              "Expected pre-change state: 'absent' or 'sha256:<64 hex>' (no weak exists check)",
          },
          purpose: {
            type: "string",
            description: "Purpose of the file write operation",
          },
          riskSummary: {
            type: "string",
            description: "Risk summary for approval workflow",
          },
        },
      },
      required: ["target", "candidateContent", "contentSha256", "expectedTargetState", "purpose", "riskSummary"],
      side_effects: "write" as const,
      risk_level: "medium" as const,
    },
  },
  // file.move - similar to file.write but for moves
  {
    tool: "file.move" as ApprovalClass,
    schema: {
      tool: "file.move",
      parameters: {
        type: "object",
        properties: {
          target: {
            type: "string",
            description: "Canonical absolute target path",
          },
          source: {
            type: "string",
            description: "Canonical absolute source path",
          },
          expectedTargetState: {
            type: "string",
            description: "Expected destination state: 'absent' or 'sha256:<64 hex>'",
          },
          expectedSourceState: {
            type: "string",
            description: "Expected source SHA-256 state before move",
          },
          purpose: {
            type: "string",
            description: "Purpose of the file move operation",
          },
          riskSummary: {
            type: "string",
            description: "Risk summary for approval workflow",
          },
        },
      },
      required: ["target", "source", "expectedTargetState", "expectedSourceState", "purpose", "riskSummary"],
      side_effects: "write" as const,
      risk_level: "medium" as const,
    },
  },
  // terminal.execute - high risk, requires exact command match
  {
    tool: "terminal.execute" as ApprovalClass,
    schema: {
      tool: "terminal.execute",
      parameters: {
        type: "object",
        properties: {
          command: {
            type: "string",
            description:
              "Exact executable command to run (not shell concatenation)",
          },
          arguments: {
            type: "array",
            description:
              "Argument vector (never shell-joined); empty array for no args",
            items: {
              type: "string",
            },
          },
          workingDirectory: {
            type: "string",
            description:
              "Working directory for command execution; must be allowed",
          },
          timeoutMs: {
            type: "integer",
            description:
              "Optional timeout in milliseconds; default from policy config",
          },
          maxMemoryMB: {
            type: "integer",
            description:
              "Optional max memory in MB; default from policy config",
          },
          maxCpuPercent: {
            type: "integer",
            description:
              "Optional max CPU percentage; default from policy config",
          },
        },
      },
      required: ["command", "workingDirectory"],
      side_effects: "execute" as const,
      risk_level: "high" as const,
    },
  },
  // git.commit - requires repository verification
  {
    tool: "git.commit" as ApprovalClass,
    schema: {
      tool: "git.commit",
      parameters: {
        type: "object",
        properties: {
          message: {
            type: "string",
            description: "Commit message following conventional commits format",
          },
          files: {
            type: "array",
            description:
              "List of file paths to commit; relative to task workspace",
            items: {
              type: "string",
            },
          },
          allowEmpty: {
            type: "boolean",
            description:
              "Allow commits with no changes to tracked files",
            default: false,
          },
        },
      },
      required: ["message"],
      side_effects: "write" as const,
      risk_level: "high" as const,
    },
  },
  // git.push - requires repository verification
  {
    tool: "git.push" as ApprovalClass,
    schema: {
      tool: "git.push",
      parameters: {
        type: "object",
        properties: {
          remote: {
            type: "string",
            description: "Remote name (e.g., 'origin') or URL",
          },
          force: {
            type: "boolean",
            description:
              "Force push (overrides fast-forward protection)",
            default: false,
          },
        },
      },
      required: ["remote"],
      side_effects: "network" as const,
      risk_level: "high" as const,
    },
  },
  // git.merge - requires repository verification
  {
    tool: "git.merge" as ApprovalClass,
    schema: {
      tool: "git.merge",
      parameters: {
        type: "object",
        properties: {
          branch: {
            type: "string",
            description: "Branch name to merge from",
          },
          strategy: {
            type: "string",
            description:
              "Merge strategy (recursive, octopus, etc.)",
            default: "recursive",
          },
          noFF: {
            type: "boolean",
            description:
              "No-ff merge (always create merge commit even if fast-forward possible)",
            default: false,
          },
        },
      },
      required: ["branch"],
      side_effects: "write" as const,
      risk_level: "high" as const,
    },
  },
  // git.remote.change - requires repository verification
  {
    tool: "git.remote.change" as ApprovalClass,
    schema: {
      tool: "git.remote.change",
      parameters: {
        type: "object",
        properties: {
          name: {
            type: "string",
            description: "Name of the remote to change or add",
          },
          url: {
            type: "string",
            description: "New URL for the remote",
          },
          fetch: {
            type: "boolean",
            description: "Whether to update fetch URLs",
            default: true,
          },
        },
      },
      required: ["name", "url"],
      side_effects: "network" as const,
      risk_level: "high" as const,
    },
  },
  // network.egress - network communication, high risk
  {
    tool: "network.egress" as ApprovalClass,
    schema: {
      tool: "network.egress",
      parameters: {
        type: "object",
        properties: {
          hostname: {
            type: "string",
            description:
              "Target hostname for network egress; must be in allowlist",
          },
          protocol: {
            type: "string",
            description:
              "Protocol to use (http, https); others blocked by policy",
          },
          port: {
            type: "integer",
            description:
              "Target port number; default 443 for https, 80 for http",
          },
          headers: {
            type: "array",
            description:
              "Optional request headers; each header: {name, value}",
            items: {
              type: "object",
              properties: {
                name: { type: "string" },
                value: { type: "string" },
              },
              required: ["name", "value"],
            },
          },
          body: {
            type: "string",
            description: "Optional request body; must not contain secrets",
          },
        },
      },
      required: ["hostname", "protocol"],
      side_effects: "network" as const,
      risk_level: "high" as const,
    },
  },
  // file.delete - file removal operation
  {
    tool: "file.delete" as ApprovalClass,
    schema: {
      tool: "file.delete",
      parameters: {
        type: "object",
        properties: {
          target: {
            type: "string",
            description: "Canonical absolute path of file to delete",
          },
          expectedTargetState: {
            type: "string",
            description: "Expected file SHA-256 state before deletion",
          },
          force: {
            type: "boolean",
            description:
              "Force deletion without confirmation; defaults to false",
            default: false,
          },
        },
      },
      required: ["target", "expectedTargetState"],
      side_effects: "write" as const,
      risk_level: "medium" as const,
    },
  },
];

/**
 * Initialize the tool registry with default schemas for all ApprovalClass values.
 * Must be called once before tool validation is used.
 * @returns initialized ToolRegistry instance
 */
export function initializeToolRegistry(): ToolRegistry {
  const registry = new ToolRegistry();

  // Register all default schemas
  for (const entry of defaultSchemas) {
    registry.register(entry.tool, entry.schema);
  }

  return registry;
}

/**
 * Get the pre-initialized tool registry instance.
 * Convenience function for direct schema access.
 */
export const defaultToolRegistry: ToolRegistry = initializeToolRegistry();

// ToolRegistry type is already exported via the class declaration above.

/**
 * MCP integration types and interfaces.
 */

/** MCP operation result */
export interface MCPOperationResult {
  /** Success status */
  success: boolean;
  /** Result data */
  data?: any;
  /** Error message if failed */
  error?: string;
  /** Execution metadata */
  metadata?: Record<string, any>;
}

/** Approval proof supplied by a trusted caller for an MCPIntegration invocation. */
export interface MCPApprovalAuthorizationProof {
  readonly approvalId: string;
  readonly nonce: string;
  readonly taskId: string;
  readonly projectId: string;
  readonly agentSessionId: string;
  readonly decidedBy?: string;
}

/** Optional invocation metadata supplied by a trusted broker runtime. */
export interface MCPInvocationOptions {
  readonly authorization?: MCPApprovalAuthorizationProof;
}

/** MCP tool invocation context */
export interface MCPInvocationContext {
  /** Agent making the request */
  agent: "opencode" | "codex" | "claude";
  /** Working directory for the operation */
  workingDirectory: string;
  /** Original request arguments */
  originalArgs: Record<string, any>;
  /** Request correlation ID */
  correlationId: string;
  /** Optional approval proof for the trusted authorization gate. */
  authorization?: MCPApprovalAuthorizationProof;
}

/** MCP tool handler function type */
export type MCPToolHandler = (
  tool: ApprovalClass,
  args: Record<string, any>,
  context: MCPInvocationContext,
) => Promise<MCPOperationResult>;

/** Authorization must be supplied by a trusted broker; absence means deny. */
export type MCPAuthorizationGate = (
  tool: ApprovalClass,
  args: Record<string, any>,
  context: MCPInvocationContext,
) => Promise<boolean>;

/**
 * MCP integration module for the ToolRegistry.
 * Provides registry-to-MCP adapter bridging for filesystem, terminal,
 * and other brokered operations.
 */
export class MCPIntegration {
  private handlers: Map<ApprovalClass, MCPToolHandler> = new Map();
  private registry: ToolRegistry;
  private authorize: MCPAuthorizationGate;

  /**
   * Create a new MCP integration instance.
   * A trusted authorization gate is mandatory for execution; omitted gates deny all.
   */
  constructor(registry: ToolRegistry, authorize?: MCPAuthorizationGate) {
    this.registry = registry;
    this.authorize = authorize ?? (async () => false);
  }

  /**
   * Register an MCP handler for a specific tool.
   * The handler executes the tool through the appropriate MCP adapter.
   * @param tool - ApprovalClass tool name
   * @param handler - async function that executes the tool
   */
  registerHandler(
    tool: ApprovalClass,
    handler: MCPToolHandler,
  ): void {
    if (!this.registry.hasTool(tool)) throw new Error(`Cannot register handler for unknown tool: ${tool}`);
    if (this.handlers.has(tool)) throw new Error(`Handler already registered for tool: ${tool}`);
    this.handlers.set(tool, handler);
  }

  /**
   * Get the registered MCP handler for a tool.
   * @param tool - ApprovalClass tool name
   * @returns handler function or null if not registered
   */
  getHandler(tool: ApprovalClass): MCPToolHandler | null {
    return this.handlers.get(tool) ?? null;
  }

  /**
   * Invoke a tool through its registered MCP handler.
   * @param tool - ApprovalClass tool name
   * @param args - tool-specific arguments
   * @param agent - agent making the request
   * @param workingDirectory - working directory context
   * @param correlationId - request correlation ID
   * @returns MCP operation result
   */
  async invoke(
    tool: ApprovalClass,
    args: Record<string, any>,
    agent: "opencode" | "codex" | "claude",
    workingDirectory: string,
    correlationId?: string,
    options?: MCPInvocationOptions,
  ): Promise<MCPOperationResult> {
    // Snapshot caller-owned input before the first await to prevent TOCTOU mutation.
    if (typeof workingDirectory !== "string" || !workingDirectory.trim()) return { success: false, error: "Working directory is required" };
    let requestArgs: Record<string, any>;
    try { requestArgs = structuredClone(args); } catch { return { success: false, error: "Arguments must be cloneable JSON data" }; }

    // Validate args against schema first
    const schema = this.registry.getSchema(tool);
    if (!schema) {
      return {
        success: false,
        error: `Unknown tool: ${tool}. Tool not registered in registry.`,
      };
    }

    // Schema validation is not authorization; both checks are required.
    const validationResult = await this.registry.validateArgs(tool, requestArgs);
    if (!validationResult.valid) {
      return {
        success: false,
        error: `Argument validation failed: ${validationResult.errors.map((e) => e.reason).join("; ")}`,
      };
    }

    // Get registered handler
    const handler = this.handlers.get(tool);
    if (!handler) {
      return {
        success: false,
        error: `No MCP handler registered for tool: ${tool}`,
      };
    }

    // Build invocation context
    const authorization = options?.authorization ? { ...options.authorization } : undefined;
    const context: MCPInvocationContext = {
      agent,
      workingDirectory,
      originalArgs: structuredClone(requestArgs),
      correlationId: typeof correlationId === "string" && correlationId.length >= 8 && correlationId.length <= 128 ? correlationId : crypto.randomUUID(),
      ...(authorization ? { authorization } : {}),
    };

    // Require explicit authorization before invoking any side-effecting handler.
    // Give the gate and the handler isolated snapshots so neither can mutate the
    // arguments or context that the other one sees (approval TOCTOU protection).
    try {
      const authArgs = structuredClone(requestArgs);
      const authContext: MCPInvocationContext = {
        ...context,
        originalArgs: structuredClone(requestArgs),
        ...(authorization ? { authorization: { ...authorization } } : {}),
      };
      if (!(await this.authorize(tool, authArgs, authContext))) {
        return { success: false, error: "Authorization denied: no valid broker approval was provided" };
      }
      const handlerArgs = structuredClone(requestArgs);
      const handlerContext: MCPInvocationContext = {
        ...context,
        originalArgs: structuredClone(requestArgs),
        ...(authorization ? { authorization: { ...authorization } } : {}),
      };
      return await handler(tool, handlerArgs, handlerContext);
    } catch (error: unknown) {
      return {
        success: false,
        error: `Handler execution failed: ${error instanceof Error ? error.message : "unknown error"}`,
      };
    }
  }

  /**
   * Discover all registered MCP tools and their handlers.
   * @returns ReadonlyMap of ApprovalClass to handler info
   */
  discoverTools(): ReadonlyMap<ApprovalClass, { handler: MCPToolHandler; schema: NormalizedToolSchema }> {
    const result = new Map<ApprovalClass, { handler: MCPToolHandler; schema: NormalizedToolSchema }>();

    for (const [tool, handler] of this.handlers) {
      const schema = this.registry.getSchema(tool);
      if (schema) {
        result.set(tool, { handler, schema });
      }
    }

    return result;
  }

  /**
   * Validate arguments against the tool's schema.
   * @param tool - ApprovalClass tool name
   * @param args - arguments to validate
   * @returns ValidationResult
   */
  async validateArgs(
    tool: ApprovalClass,
    args: Record<string, any>,
  ): Promise<{ valid: boolean; errors: Array<{ field: string; reason: string }>; riskScore: number; approved: boolean }> {
    return this.registry.validateArgs(tool, args);
  }
}

/**
 * Create an MCP integration instance for the given registry.
 * @param registry - ToolRegistry instance
 * @returns new MCPIntegration instance
 */
export function createMCPIntegration(registry: ToolRegistry, authorize?: MCPAuthorizationGate): MCPIntegration {
  return new MCPIntegration(registry, authorize);
}