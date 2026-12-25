/**
 * MIZ Enterprise Policy Engine.
 *
 * Multi-tenant policy support with tenant isolation, policy versioning,
 * migration, and conditional policy rules (time-of-day, user-role, project-phase).
 *
 * Builds on the base PolicyEngine (default-DENY) and preserves all Phase 1-2
 * constraints: default deny, approval binding, host-native disclosure.
 */

import path from "node:path";
import type { PolicyEngineConfig, PolicyEvaluation, OperationType } from "./policy-types.js";
import { PolicyEngine } from "./policy-engine.js";

/** Tenant identifier. */
export type TenantId = string;

/** Policy version string (semver). */
export type PolicyVersion = string;

/** Time-of-day condition (HH:MM, 24h). */
export interface TimeCondition {
  readonly start: string;
  readonly end: string;
  readonly timezone?: string;
}

/** User role for conditional rules. */
export type UserRole = "admin" | "developer" | "reviewer" | "viewer" | "service";

/** Project phase for conditional rules. */
export type ProjectPhase = "planning" | "development" | "review" | "deployment" | "maintenance";

/** Conditional rule: applies only when conditions match. */
export interface ConditionalRule {
  readonly id: string;
  readonly operation: OperationType;
  readonly effect: "ALLOW" | "DENY";
  readonly reason: string;
  readonly enabled: boolean;
  readonly conditions?: {
    readonly timeOfDay?: TimeCondition;
    readonly userRoles?: ReadonlyArray<UserRole>;
    readonly projectPhases?: ReadonlyArray<ProjectPhase>;
    readonly tenantIds?: ReadonlyArray<TenantId>;
  };
}

/** Tenant-scoped policy configuration. */
export interface TenantPolicyConfig extends PolicyEngineConfig {
  readonly tenantId: TenantId;
  readonly version: PolicyVersion;
  readonly parentTenantId?: TenantId;
  readonly conditionalRules: ReadonlyArray<ConditionalRule>;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** Policy version record for migration tracking. */
export interface PolicyVersionRecord {
  readonly version: PolicyVersion;
  readonly tenantId: TenantId;
  readonly config: TenantPolicyConfig;
  readonly createdAt: string;
  readonly changelog?: string;
}

/** Result of a tenant policy evaluation. */
export interface EnterprisePolicyEvaluation extends PolicyEvaluation {
  readonly tenantId: TenantId;
  readonly version: PolicyVersion;
  readonly matchedRuleId?: string;
  readonly conditionsEvaluated?: ReadonlyArray<string>;
}

/**
 * Enterprise Policy Engine.
 *
 * Provides multi-tenant policy support, tenant isolation, policy inheritance,
 * versioning, migration, and conditional rules.
 */
export class EnterprisePolicyEngine {
  private tenants: Map<TenantId, TenantPolicyConfig> = new Map();
  private versions: Map<TenantId, PolicyVersionRecord[]> = new Map();
  private baseEngine: (config: PolicyEngineConfig) => PolicyEngine;

  constructor(baseEngineFactory?: (config: PolicyEngineConfig) => PolicyEngine) {
    this.baseEngine = baseEngineFactory ?? ((cfg) => new PolicyEngine(cfg));
  }

  /** Register a new tenant with an initial policy config. */
  registerTenant(config: TenantPolicyConfig): void {
    this.validateTenantConfig(config);
    if (this.tenants.has(config.tenantId)) throw new Error(`Tenant already registered: ${config.tenantId}`);
    if (config.parentTenantId && !this.tenants.has(config.parentTenantId)) throw new Error(`Unknown parent tenant: ${config.parentTenantId}`);
    const safeConfig = structuredClone(config);
    this.tenants.set(config.tenantId, safeConfig);
    this.versions.set(config.tenantId, [{ version: safeConfig.version, tenantId: safeConfig.tenantId, config: structuredClone(safeConfig), createdAt: safeConfig.createdAt, changelog: "initial" }]);
  }

  /** Get a tenant's policy config. */
  getTenant(tenantId: TenantId): TenantPolicyConfig | undefined {
    const config = this.tenants.get(tenantId);
    return config ? structuredClone(config) : undefined;
  }

  /** List all registered tenants. */
  listTenants(): TenantId[] {
    return Array.from(this.tenants.keys());
  }

  /** Remove a tenant (and its versions). */
  removeTenant(tenantId: TenantId): boolean {
    if (Array.from(this.tenants.values()).some((tenant) => tenant.parentTenantId === tenantId)) return false;
    this.versions.delete(tenantId);
    return this.tenants.delete(tenantId);
  }

  /** Update a tenant's policy (creates a new version). */
  updateTenantPolicy(
    tenantId: TenantId,
    newConfig: Omit<TenantPolicyConfig, "tenantId" | "createdAt">,
    changelog?: string,
  ): PolicyVersion {
    const existing = this.tenants.get(tenantId);
    if (!existing) {
      throw new Error(`Unknown tenant: ${tenantId}`);
    }
    const version = newConfig.version;
    if (!this.isNewerVersion(version, existing.version)) throw new Error("Policy version must be a newer semantic version");
    const fullConfig: TenantPolicyConfig = {
      ...newConfig,
      tenantId,
      createdAt: existing.createdAt,
      updatedAt: new Date().toISOString(),
    };
    this.validateTenantConfig(fullConfig);
    if (fullConfig.parentTenantId) {
      if (!this.tenants.has(fullConfig.parentTenantId)) throw new Error(`Unknown parent tenant: ${fullConfig.parentTenantId}`);
      let ancestor: TenantPolicyConfig | undefined = this.tenants.get(fullConfig.parentTenantId);
      const visited = new Set<TenantId>();
      while (ancestor) {
        if (ancestor.tenantId === tenantId || visited.has(ancestor.tenantId)) throw new Error("Tenant parent hierarchy cycle detected");
        visited.add(ancestor.tenantId);
        ancestor = ancestor.parentTenantId ? this.tenants.get(ancestor.parentTenantId) : undefined;
      }
    }
    this.tenants.set(tenantId, structuredClone(fullConfig));
    const records = this.versions.get(tenantId) ?? [];
    records.push({ version, tenantId, config: structuredClone(fullConfig), createdAt: fullConfig.updatedAt, changelog });
    this.versions.set(tenantId, records);
    return version;
  }

  /** Get version history for a tenant. */
  getVersionHistory(tenantId: TenantId): PolicyVersionRecord[] {
    return structuredClone(this.versions.get(tenantId) ?? []);
  }

  /** Rollback a tenant to a previous version. */
  rollback(tenantId: TenantId, targetVersion: PolicyVersion): boolean {
    const records = this.versions.get(tenantId);
    if (!records) return false;
    const target = records.find((record) => record.version === targetVersion);
    const current = this.tenants.get(tenantId);
    if (!target || !current) return false;
    const [major, minor, patch] = current.version.split(".").map(Number);
    const nextVersion = `${major}.${minor}.${patch + 1}`;
    const restored: TenantPolicyConfig = { ...structuredClone(target.config), version: nextVersion, updatedAt: new Date().toISOString() };
    this.validateTenantConfig(restored);
    this.tenants.set(tenantId, restored);
    records.push({ version: nextVersion, tenantId, config: structuredClone(restored), createdAt: restored.updatedAt, changelog: `rollback to ${targetVersion}` });
    return true;
  }

  private validateTenantConfig(config: TenantPolicyConfig): void {
    if (!config.tenantId?.trim() || !/^[0-9]+\.[0-9]+\.[0-9]+$/.test(config.version)) throw new Error("Tenant ID and semantic policy version are required");
    if (!Number.isFinite(Date.parse(config.createdAt)) || !Number.isFinite(Date.parse(config.updatedAt))) throw new Error("Tenant policy timestamps must be valid");
    if (!Array.isArray(config.conditionalRules)) throw new Error("conditionalRules must be an array");
    const ruleIds = new Set<string>();
    for (const rule of config.conditionalRules) {
      if (!rule.id?.trim() || !rule.reason?.trim() || !rule.operation || typeof rule.enabled !== "boolean" || ruleIds.has(rule.id)) throw new Error("Conditional policy rules require unique IDs, operations, reasons and enabled flags");
      ruleIds.add(rule.id);
    }
    // Reuse the base engine's strict default-DENY and policy-shape validation.
    new PolicyEngine(config);
  }

  private isNewerVersion(next: string, current: string): boolean {
    const parse = (value: string) => /^[0-9]+\.[0-9]+\.[0-9]+$/.test(value) ? value.split(".").map(Number) : null;
    const a = parse(next);
    const b = parse(current);
    if (!a || !b) return false;
    for (let index = 0; index < 3; index++) {
      if (a[index] > b[index]) return true;
      if (a[index] < b[index]) return false;
    }
    return false;
  }

  /** Check tenant isolation: operation target must belong to tenant scope. */
  checkTenantIsolation(tenantId: TenantId, targetTenantId: TenantId): boolean {
    // Parent-child policy inheritance is not data-plane authorization.
    return this.tenants.has(tenantId) && this.tenants.has(targetTenantId) && tenantId === targetTenantId;
  }

  /** Evaluate policy for a tenant with conditional rules. */
  evaluate(
    tenantId: TenantId,
    operation: OperationType,
    target: string,
    workingDirectory: string,
    agent: "opencode" | "codex" | "claude",
    context?: {
      userRole?: UserRole;
      projectPhase?: ProjectPhase;
      now?: Date;
      projectId?: string;
    },
  ): EnterprisePolicyEvaluation {
    const config = this.tenants.get(tenantId);
    if (!config) {
      return {
        decision: "DENY",
        ruleId: "UNKNOWN_TENANT",
        reason: `Unknown tenant: ${tenantId}`,
        tenantId,
        version: "0.0.0",
      };
    }

    const now = context?.now ?? new Date();
    const conditionsEvaluated: string[] = [];
    if (!context?.projectId?.trim()) {
      return { decision: "DENY", ruleId: "PROJECT_CONTEXT_REQUIRED", reason: "An explicit projectId is required for tenant policy evaluation", tenantId, version: config.version, conditionsEvaluated };
    }

    // 1. Base policy evaluation (tenant scope is not a substitute for project identity).
    const baseEngine = this.baseEngine(config);
    if (operation.startsWith("file.")) {
      if (!workingDirectory?.trim()) return { decision: "DENY", ruleId: "WORKING_DIRECTORY_REQUIRED", reason: "A working directory is required for file operations", tenantId, version: config.version, conditionsEvaluated };
      const pathApi = path.win32.isAbsolute(target) ? path.win32 : path;
      if (!pathApi.isAbsolute(target) || !pathApi.isAbsolute(workingDirectory)) {
        return { decision: "DENY", ruleId: "INVALID_FILE_PATH", reason: "File target and working directory must be absolute paths", tenantId, version: config.version, conditionsEvaluated };
      }
      const canonicalTarget = pathApi.resolve(target);
      const canonicalWorkingDirectory = pathApi.resolve(workingDirectory);
      const relativeTarget = pathApi.relative(canonicalWorkingDirectory, canonicalTarget);
      if (relativeTarget === ".." || relativeTarget.startsWith(".." + pathApi.sep) || pathApi.isAbsolute(relativeTarget)) {
        return { decision: "DENY", ruleId: "TARGET_OUTSIDE_WORKING_DIRECTORY", reason: "File target is outside the supplied working directory", tenantId, version: config.version, conditionsEvaluated };
      }
    }
    const baseResult = baseEngine.evaluate(operation, target, agent, context.projectId);
    if (baseResult.decision === "DENY") {
      return {
        ...baseResult,
        tenantId,
        version: config.version,
        conditionsEvaluated,
      };
    }

    // 2. Evaluate conditional rules
    const matchedConditionals = config.conditionalRules.filter((rule) => {
      if (!rule.enabled || rule.operation !== operation) return false;
      const conds = rule.conditions;
      if (!conds) return true;

      // Time-of-day check
      if (conds.timeOfDay) {
        conditionsEvaluated.push("timeOfDay");
        if (!this.isWithinTimeWindow(now, conds.timeOfDay)) return false;
      }
      // User role check
      if (conds.userRoles && conds.userRoles.length > 0) {
        conditionsEvaluated.push("userRole");
        if (!context?.userRole || !conds.userRoles.includes(context.userRole)) return false;
      }
      // Project phase check
      if (conds.projectPhases && conds.projectPhases.length > 0) {
        conditionsEvaluated.push("projectPhase");
        if (!context?.projectPhase || !conds.projectPhases.includes(context.projectPhase)) return false;
      }
      // Tenant check
      if (conds.tenantIds && conds.tenantIds.length > 0) {
        conditionsEvaluated.push("tenantId");
        if (!conds.tenantIds.includes(tenantId)) return false;
      }
      return true;
    });

    // Explicit DENY always wins, independent of declaration order.
    const matchedConditional = matchedConditionals.find((rule) => rule.effect === "DENY")
      ?? matchedConditionals.find((rule) => rule.effect === "ALLOW");
    if (matchedConditional) {
      return {
        decision: matchedConditional.effect,
        ruleId: matchedConditional.id,
        reason: matchedConditional.reason,
        tenantId,
        version: config.version,
        matchedRuleId: matchedConditional.id,
        conditionsEvaluated,
      };
    }

    // 3. Default: inherit base decision
    return {
      decision: baseResult.decision,
      ruleId: baseResult.ruleId,
      reason: baseResult.reason,
      tenantId,
      version: config.version,
      conditionsEvaluated,
    };
  }

  /** Check if a time falls within a time window. */
  private isWithinTimeWindow(now: Date, window: TimeCondition): boolean {
    const timePattern = /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/;
    if (!timePattern.test(window.start) || !timePattern.test(window.end) || !Number.isFinite(now.getTime())) return false;
    let hour = now.getHours();
    let minute = now.getMinutes();
    if (window.timezone) {
      try {
        const parts = new Intl.DateTimeFormat("en-GB", { timeZone: window.timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
        hour = Number(parts.find((part) => part.type === "hour")?.value);
        minute = Number(parts.find((part) => part.type === "minute")?.value);
        if (!Number.isInteger(hour) || !Number.isInteger(minute)) return false;
      } catch {
        return false;
      }
    }
    const [sh, sm] = window.start.split(":").map(Number);
    const [eh, em] = window.end.split(":").map(Number);
    const minutes = hour * 60 + minute;
    const startMin = sh * 60 + sm;
    const endMin = eh * 60 + em;
    if (startMin <= endMin) {
      return minutes >= startMin && minutes <= endMin;
    }
    // overnight window
    return minutes >= startMin || minutes <= endMin;
  }

  /** Get config for a tenant (for compatibility with base PolicyEngine). */
  getConfig(tenantId: TenantId): TenantPolicyConfig | undefined {
    return this.tenants.get(tenantId);
  }
}

export default EnterprisePolicyEngine;
