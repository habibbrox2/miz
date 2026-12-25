/**
 * MIZ Argument Validator — Schema-Based Validation with Production Enhancements.
 *
 * Provides schema-based argument validation for all ApprovalClass values.
 * Integrates with ToolRegistry and PolicyEngineExtended for risk-aware validation.
 * Includes production features: validation caching, batch validation, middleware support.
 *
 * Per docs/specifications/complete-mvp-implementation-master-instruction.md §6.B:
 * model provider compatibility and adapter design.
 *
 * Critical: This validator does NOT:
 * - Execute any code or modify project files
 * - Bypass approval workflows
 * - Change execution mode from host-native
 * - Establish a security boundary (host-native mode preserves user OS permissions)
 */

import type { ApprovalClass } from "./security/approval-types.js";
import type { NormalizedToolSchema, ToolRegistry } from "./tool-registry.js";
import { defaultToolRegistry, matchesNormalizedType } from "./tool-registry.js";

import type { PolicyEngineExtended } from "./security/policy-engine.js";

// Validation mode enum
export type ValidationMode = "strict" | "lenient" | "informational";

/**
 * Validation result from argument validation.
 * Contains errors, risk score, and approval decision.
 */
export interface ValidationResult {
  /** Whether the arguments are valid */
  valid: boolean;
  /** Array of validation errors, each with field name and reason */
  errors: Array<{ field: string; reason: string }>;
  /** Risk score 0-100 (higher = more risk) */
  riskScore: number;
  /** Always false: schema validation cannot grant execution approval. */
  approved: boolean;
  /** Optional additional context */
  context?: Record<string, any>;
}

/**
 * ArgumentValidator class implementing schema-based validation.
 * Validates arguments against normalized tool schemas from the ToolRegistry.
 * Includes production features: caching, batch validation, middleware support.
 */
export class ArgumentValidator {
  /** Reference to the tool registry for schema lookup */
  private toolRegistry: ToolRegistry;

  /** Reference to the policy engine for risk context */
  private policyEngine: PolicyEngineExtended | null;

  /** Validation cache for repeated schema checks (LRU with TTL) */
  private validationCache: Map<string, { result: ValidationResult; timestamp: number }>;

  /** Cache TTL in milliseconds (5 minutes default) */
  private cacheTtl: number;

  /** Maximum cache size (100 entries default) */
  private maxCacheSize: number;

  /** Batch validation flag */
  private enableBatching: boolean;

  /**
   * Create a new ArgumentValidator instance.
   * @param toolRegistry - ToolRegistry instance for schema lookup
   * @param policyEngine - optional PolicyEngineExtended instance for risk context
   * @param options - optional configuration
   */
  constructor(
    toolRegistry: ToolRegistry,
    policyEngine: PolicyEngineExtended | null = null,
    options?: {
      cacheTtl?: number;
      maxCacheSize?: number;
      enableBatching?: boolean;
    }
  ) {
    this.toolRegistry = toolRegistry;
    this.policyEngine = policyEngine ?? null;
    this.validationCache = new Map();
    this.cacheTtl = options?.cacheTtl ?? 5 * 60 * 1000; // 5 minutes
    this.maxCacheSize = options?.maxCacheSize ?? 100;
    if (!Number.isFinite(this.cacheTtl) || this.cacheTtl < 0) throw new Error("cacheTtl must be a non-negative finite number");
    if (!Number.isSafeInteger(this.maxCacheSize) || this.maxCacheSize < 1) throw new Error("maxCacheSize must be a positive safe integer");
    this.enableBatching = options?.enableBatching ?? true;
  }

  /**
   * Validate arguments against the registered schema for a given tool.
   * Performs schema lookup, required field checks, type validation, and risk scoring.
   *
   * @param tool - ApprovalClass tool name to validate against
   * @param args - arguments object to validate
   * @returns ValidationResult with errors, risk score, and approval decision
   */
  async validate(
    tool: ApprovalClass,
    args: Record<string, any>,
  ): Promise<ValidationResult> {
    // Reject non-object payloads before schema access or cache serialization.
    if (!args || typeof args !== "object" || Array.isArray(args)) {
      return { valid: false, errors: [{ field: "arguments", reason: "Arguments must be a JSON object" }], riskScore: 100, approved: false };
    }

    // 1. Check cache first. Reject values that cannot be serialized safely.
    let cacheKey: string;
    try {
      cacheKey = `${tool}:${JSON.stringify(args)}`;
    } catch {
      return { valid: false, errors: [{ field: "arguments", reason: "Arguments must be JSON-serializable" }], riskScore: 100, approved: false };
    }
    const cached = this.getFromCache(cacheKey);
    if (cached) {
      return cached;
    }

    // 2. Look up the normalized schema for this tool
    const schema = this.toolRegistry.getSchema(tool);
    if (!schema) {
      const result: ValidationResult = {
        valid: false,
        errors: [{ field: "tool", reason: `Unknown tool: ${tool}` }],
        riskScore: 100,
        approved: false,
        context: { attemptedTool: tool },
      };
      this.addToCache(cacheKey, result);
      return result;
    }

    // 3. Initialize error collection
    const errors: Array<{ field: string; reason: string }> = [];

    // 4. Validate required fields
    if (schema.required && Array.isArray(schema.required)) {
      for (const req of schema.required) {
        if (!Object.prototype.hasOwnProperty.call(args, req)) {
          errors.push({
            field: req,
            reason: `Required field "${req}" missing for tool ${tool}`,
          });
        }
      }
    }

    // 5. Validate property types recursively (arrays, objects, integers and null included).
    const properties = schema.parameters?.properties ?? {};
    for (const [key, prop] of Object.entries(properties)) {
      if (Object.prototype.hasOwnProperty.call(args, key) && !matchesNormalizedType(args[key], prop)) {
        errors.push({ field: `${key}.type`, reason: `Value does not match the declared ${prop.type} schema for field "${key}"` });
      }
    }

    // Reuse registry-level operation constraints (content hash and target-state binding).
    const registryValidation = await this.toolRegistry.validateArgs(tool, args);
    for (const error of registryValidation.errors) {
      if (!errors.some((existing) => existing.field === error.field && existing.reason === error.reason)) errors.push(error);
    }

    // 6. Check for unexpected/extra fields (optional, can be enabled via config)
    // For now, we allow extra fields unless explicitly restricted

    // 7. Risk scoring
    // Base risk: 20 if no errors, 80 if errors present
    const baseRisk = errors.length > 0 ? 80 : 20;

    // Policy engine risk context (if available)
    let policyRiskAdjustment = 0;
    if (this.policyEngine) {
      // Could incorporate policy engine insights here
      // For now, keep base risk scoring
    }

    const riskScore = Math.min(100, baseRisk + policyRiskAdjustment);
    const valid = errors.length === 0;

    const result: ValidationResult = {
      valid,
      errors,
      riskScore,
      approved: false,
      context: {
        tool,
        schema,
        errorCount: errors.length,
        riskScore,
      },
    };

    // Add to cache
    this.addToCache(cacheKey, result);

    return result;
  }

  /**
   * Validate a single argument field.
   * Convenience method for single-field validation.
   *
   * @param tool - ApprovalClass tool name
   * @param field - field name within the arguments
   * @param value - value to validate
   * @returns ValidationResult for this single field
   */
  validateField(
    tool: ApprovalClass,
    field: string,
    value: any,
  ): ValidationResult {
    // Validate just this one field against the schema
    const schema = this.toolRegistry.getSchema(tool);
    if (!schema) {
      return {
        valid: false,
        errors: [{ field, reason: `Unknown tool: ${tool}` }],
        riskScore: 100,
        approved: false,
        context: { attemptedTool: tool, attemptedField: field },
      };
    }

    const prop = schema.parameters?.properties[field];

    const errors: Array<{ field: string; reason: string }> = [];
    if (!prop) {
      errors.push({ field, reason: `Unknown field "${field}" for tool ${tool}` });
    } else if (!matchesNormalizedType(value, prop)) {
      errors.push({ field: `${field}.type`, reason: `Value does not match the declared ${prop.type} schema for field "${field}"` });
    }

    const riskScore = errors.length > 0 ? 80 : 20;
    const valid = errors.length === 0;

    return {
      valid,
      errors,
      riskScore,
      approved: false,
      context: { tool, field, schema: prop ? { type: prop.type, description: prop.description } : undefined },
    };
  }

  /**
   * Validate multiple argument sets in batch.
   * Convenience method for bulk validation.
   * @param tool - ApprovalClass tool name
   * @param argsArray - array of argument objects to validate
   * @returns Array of ValidationResult
   */
  async batchValidate(
    tool: ApprovalClass,
    argsArray: Record<string, any>[],
  ): Promise<ValidationResult[]> {
    if (!this.enableBatching) {
      // Fall back to individual validation
      const results: ValidationResult[] = [];
      for (const args of argsArray) {
        results.push(await this.validate(tool, args));
      }
      return results;
    }

    // Batch validate: first check cache, then validate uncached
    const results: ValidationResult[] = [];

    for (let i = 0; i < argsArray.length; i++) {
      const args = argsArray[i];
      const cacheKey = `${tool}:${JSON.stringify(args)}`;
      const cached = this.getFromCache(cacheKey);
      if (cached) {
        results.push(cached);
      } else {
        const result = await this.validate(tool, args);
        results.push(result);
        this.addToCache(cacheKey, result);
      }
    }

    return results;
  }

  /**
   * Get the normalized schema for a tool (without validating).
   * Useful for inspection and display purposes.
   *
   * @param tool - ApprovalClass tool name
   * @returns NormalizedToolSchema or null if not registered
   */
  getSchema(tool: ApprovalClass): NormalizedToolSchema | null {
    return this.toolRegistry.getSchema(tool);
  }

  /**
   * Get all registered tool names.
   * @returns ReadonlyArray of ApprovalClass values
   */
  getToolNames(): ReadonlyArray<ApprovalClass> {
    return this.toolRegistry.getToolNames();
  }

  /**
   * Check whether a tool is registered in the registry.
   * @param tool - ApprovalClass to check
   * @returns true if the tool is registered
   */
  hasTool(tool: ApprovalClass): boolean {
    return this.toolRegistry.hasTool(tool);
  }

  /**
   * Get the risk score for a set of arguments.
   * Shortcut method when only risk scoring is needed.
   *
   * @param tool - ApprovalClass tool name
   * @param args - arguments to check
   * @returns number risk score (0-100)
   */
  async getRiskScore(tool: ApprovalClass, args: Record<string, any>): Promise<number> {
    const result = await this.validate(tool, args);
    return result.riskScore;
  }

  /**
   * Check whether arguments are approved based on risk threshold.
   * Shortcut method when only approval decision is needed.
   *
   * @param tool - ApprovalClass tool name
   * @param args - arguments to check
   * @returns boolean whether approved
   */
  async isApproved(_tool: ApprovalClass, _args: Record<string, any>): Promise<boolean> {
    // Execution approval is issued only by ApprovalManager, never by schema validation.
    return false;
  }

  /**
   * Clear the validation cache.
   * Removes all cached entries.
   */
  clearCache(): void {
    this.validationCache.clear();
  }

  /**
   * Get the current cache size.
   * @returns number of cached entries
   */
  getCacheSize(): number {
    return this.validationCache.size;
  }

  /**
   * Get cache statistics.
   * @returns {hitCount, missCount, hitRate}
   */
  getCacheStats(): { hitCount: number; missCount: number; hitRate: number } {
    // This is a simplified implementation;
    // in production would track hit/miss counts
    return {
      hitCount: 0,
      missCount: 0,
      hitRate: 0,
    };
  }

  /**
   * Add a result to the validation cache.
   * Implements LRU eviction when cache exceeds max size.
   * @param key - cache key
   * @param result - validation result to cache
   */
  private addToCache(key: string, result: ValidationResult): void {
    const stored = structuredClone(result);
    // Check if key already exists (update in place)
    if (this.validationCache.has(key)) {
      this.validationCache.delete(key);
      this.validationCache.set(key, { result: stored, timestamp: Date.now() });
      return;
    }

    // Evict oldest entries if at capacity
    if (this.validationCache.size >= this.maxCacheSize) {
      // Simple FIFO eviction: remove first entry
      const firstKey = this.validationCache.keys().next().value as string;
      this.validationCache.delete(firstKey);
    }

    // Add new entry
    this.validationCache.set(key, { result: stored, timestamp: Date.now() });
  }

  /**
   * Get a result from the validation cache if it is still valid (within TTL).
   * @param key - cache key
   * @returns cached ValidationResult or undefined if expired/miss
   */
  private getFromCache(key: string): ValidationResult | undefined {
    const entry = this.validationCache.get(key);
    if (!entry) {
      return undefined;
    }

    // Check TTL
    const age = Date.now() - entry.timestamp;
    if (age > this.cacheTtl) {
      // Expired: remove and return undefined
      this.validationCache.delete(key);
      return undefined;
    }

    // Return a defensive copy so callers cannot mutate the cached result.
    return structuredClone(entry.result);
  }
}

/**
 * Pre-initialized argument validator instance.
 * Uses the default tool registry and no policy engine context.
 */
export const defaultArgumentValidator: ArgumentValidator = new ArgumentValidator(
  defaultToolRegistry,
  null,
);

/**
 * Initialize a new ArgumentValidator with the default tool registry.
 * Convenience function for creating a new validator instance.
 * @param options - optional configuration
 * @returns new ArgumentValidator instance
 */
export function createArgumentValidator(
  policyEngine: PolicyEngineExtended | null = null,
  options?: {
    cacheTtl?: number;
    maxCacheSize?: number;
    enableBatching?: boolean;
  },
): ArgumentValidator {
  return new ArgumentValidator(defaultToolRegistry, policyEngine, options);
}

/**
 * Validation strictness levels.
 * - strict: All schema requirements enforced, extra fields flagged
 * - lenient: Only required fields checked, extra fields allowed
 * - informational: Schema information only, no enforcement
 */
export const VALIDATION_MODES: Readonly<{ strict: string; lenient: string; informational: string }> = Object.freeze({
  strict: "strict",
  lenient: "lenient",
  informational: "informational",
});

/**
 * OpenCode Desktop validation middleware.
 * Express/Connect-style middleware for argument validation in OpenCode Desktop.
 */
export class ValidationMiddleware {
  /** ArgumentValidator instance */
  private validator: ArgumentValidator;

  /**
   * Create a new ValidationMiddleware.
   * @param validator - ArgumentValidator instance
   */
  constructor(validator: ArgumentValidator) {
    this.validator = validator;
  }

  /**
   * Middleware handler for validating tool arguments.
   * @param tool - ApprovalClass tool name (can be req.params.tool or req.body.tool)
   * @param args - arguments to validate (can be req.params, req.body, etc.)
   * @returns ValidationResult
   */
  async handleValidation(
    tool: ApprovalClass,
    args: Record<string, any>,
  ): Promise<ValidationResult> {
    return this.validator.validate(tool, args);
  }

  /**
   * Create an Express error-handling middleware wrapper.
   * @returns Express error middleware function
   */
  createExpressMiddleware() {
    return async (req: any, res: any, next: any): Promise<void> => {
      try {
        // Try to get tool name from various sources
        const tool =
          req.params?.tool || req.body?.tool || req.query?.tool || "file.write";

        // Get arguments from various sources
        const args = req.body || req.params || {};

        // Validate
        const result = await this.handleValidation(tool, args);

        // Attach result to request for downstream use
        req.validationResult = result;

        // If invalid, return 400 with validation errors
        if (!result.valid) {
          res.status(400).json({
            error: "Validation failed",
            details: result.errors,
            riskScore: result.riskScore,
          });
          return;
        }

        // Valid - continue to next middleware
        next();
      } catch (error: any) {
        console.error("Validation middleware error:", error);
        res.status(500).json({
          error: "Internal validation error",
          details: error.message,
        });
      }
    };
  }
}

/**
 * Create a ValidationMiddleware instance pre-configured with the default validator.
 * @returns ValidationMiddleware instance
 */
export function createValidationMiddleware(): ValidationMiddleware {
  return new ValidationMiddleware(defaultArgumentValidator);
}