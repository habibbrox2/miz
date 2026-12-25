/**
 * MIZ policy engine.
 *
 * Default-DENY allowlist enforcement per docs/specifications/complete-mvp-implementation-master-instruction.md Â§6.G (Â§300-312):
 * project allowlists, path restrictions, excluded paths, operation restrictions,
 * command policies, agent permissions, approval validation, session expiry,
 * task cancellation. Default policy: DENY.
 *
 * Tool-specific argument validation and approval routing are delegated to the registry and broker layers.
 */

import path from "node:path";
import {
  DEFAULT_POLICY_DECISION,
} from "./policy-types.js";
import type {
  AgentPermission,
  PolicyEngineConfig,
  PolicyEvaluation,
  OperationType,
} from "./policy-types.js";

/** Normalize slashes and trim redundant trailing slashes (preserving drive root like "F:/"). */
function normalizeSlashes(input: string): string {
  const replaced = input.replace(/\\/g, "/").replace(/\/+/g, "/");
  if (/^[a-zA-Z]:\/$/.test(replaced) || replaced === "/") {
    return replaced;
  }
  return replaced.replace(/\/+$/, "");
}

function normalizeForCompare(input: string): string {
  const s = normalizeSlashes(input);
  return process.platform === "win32" ? s.toLowerCase() : s;
}

/** Boundary-safe prefix match: "F:/proj" matches "F:/proj" or "F:/proj/a", never "F:/proj2". */
export function isPathUnderPrefix(target: string, prefix: string): boolean {
  const normTarget = normalizeForCompare(target);
  const normPrefix = normalizeForCompare(prefix);
  if (normTarget === normPrefix) return true;
  const boundary = normPrefix.endsWith("/") ? normPrefix : `${normPrefix}/`;
  return normTarget.startsWith(boundary);
}

/** Detect Windows Alternate Data Streams (e.g. "C:/foo/bar.txt:ads") or invalid colon usage. */
export function hasAlternateDataStream(targetPath: string): boolean {
  if (targetPath.includes("\0")) return true;
  const normalized = targetPath.replace(/\\/g, "/");
  const rest = /^[a-zA-Z]:/.test(normalized) ? normalized.slice(2) : normalized;
  return rest.includes(":");
}

/**
 * Resolve a path to its canonical absolute form and check traversal/device links.
 * This is a read-only validation helper; the OS boundary enforces at the process level.
 */
export function canonicalizePath(targetPath: string): string {
  if (!targetPath || targetPath.includes("\0")) {
    throw new Error(`Invalid empty or null-byte path`);
  }
  if (isDevicePath(targetPath)) {
    return targetPath;
  }
  if (hasAlternateDataStream(targetPath)) {
    throw new Error(`Alternate data stream or invalid colon in path: ${targetPath}`);
  }
  const normalized = normalizeSlashes(targetPath);
  if (/^[a-zA-Z]:\//.test(normalized)) {
    return path.win32.normalize(normalized).replace(/\\/g, "/");
  }
  if (normalized.startsWith("//")) {
    return normalized;
  }
  if (normalized.startsWith("/")) {
    return path.posix.normalize(normalized);
  }
  throw new Error(`Ambiguous or relative path: ${targetPath}`);
}

export function hasTraversalSegments(targetPath: string): boolean {
  const parts = targetPath.replace(/\\/g, "/").split("/");
  return parts.includes("..") || parts.includes(".");
}

export function isDevicePath(targetPath: string): boolean {
  const trimmed = targetPath.trim();
  const base = trimmed.replace(/\\/g, "/").split("/").pop() ?? "";
  return (
    /^\\\\\?\\|^\\\\\.\\|^\/\/\?\/|^\/\/\.\//i.test(trimmed) ||
    /^(COM[0-9]+|LPT[0-9]+|CON|NUL|PRN|AUX)(\..*)?$/i.test(base)
  );
}

// Re-export shared types from policy-types for consumers importing from this module.
export type {
  AgentPermission,
  CommandPolicy,
  ExcludedPathEntry,
  OperationType,
  PathAllowlistEntry,
  PolicyEngineConfig,
  PolicyEvaluation,
  PolicyRule,
} from "./policy-types.js";
export { DEFAULT_POLICY_DECISION } from "./policy-types.js";

/**
 * Base MIZ policy engine.
 *
 * Default-DENY allowlist enforcement.
 */
export class PolicyEngine {
  protected config: PolicyEngineConfig;

  constructor(config: PolicyEngineConfig) {
    if (!config || config.defaultDecision !== "DENY") throw new Error("PolicyEngine requires an explicit DENY default decision");
    for (const key of ["projectAllowlist", "excludedPaths", "operationRules", "commandPolicies", "agentPermissions"] as const) {
      if (!Array.isArray(config[key])) throw new Error(`PolicyEngine config ${key} must be an array`);
    }
    this.config = structuredClone(config);
  }

  evaluate(
    operation: OperationType,
    target: string,
    agent: AgentPermission["agent"],
    projectId: string,
  ): PolicyEvaluation {
    let decision: PolicyEvaluation["decision"] = DEFAULT_POLICY_DECISION;
    let reason = `Default deny for operation ${operation}`;
    let ruleId: string | undefined;

    let canonical: string;
    try {
      if (isDevicePath(target)) {
        return { decision: "DENY", ruleId: "EXCLUDED_DEVICE_PATH", reason: "Device path rejected" };
      }
      if (hasAlternateDataStream(target)) {
        return { decision: "DENY", ruleId: "EXCLUDED_ADS", reason: "Alternate data stream rejected" };
      }
      if (hasTraversalSegments(target)) {
        return { decision: "DENY", ruleId: "EXCLUDED_TRAVERSAL", reason: "Path traversal rejected" };
      }
      canonical = canonicalizePath(target);
      for (const excluded of this.config.excludedPaths) {
        if (isPathUnderPrefix(canonical, excluded.path)) {
          return {
            decision: "DENY",
            ruleId: "EXCLUDED_PATH",
            reason: `Path excluded: ${excluded.reason}`,
          };
        }
      }
    } catch {
      return { decision: "DENY", ruleId: "INVALID_PATH", reason: "Cannot canonicalize target path" };
    }

    const inAllowlist = this.config.projectAllowlist.some((entry) => {
      try {
        return isPathUnderPrefix(canonical, entry.pathPrefix);
      } catch {
        return false;
      }
    });
    if (!inAllowlist) {
      return { decision: "DENY", ruleId: "NOT_IN_ALLOWLIST", reason: "Target outside project allowlist" };
    }

    const matchingRules = this.config.operationRules.filter((r) => r.operation === operation && r.enabled);
    const opRule = matchingRules.find((rule) => rule.effect === "DENY")
      ?? matchingRules.find((rule) => rule.effect === "ALLOW");
    if (opRule) {
      decision = opRule.effect;
      reason = opRule.reason;
      ruleId = opRule.id;
    }

    const agentPerm = this.config.agentPermissions.find((p) => p.agent === agent);
    if (!agentPerm) {
      return { decision: "DENY", ruleId: "AGENT_NOT_REGISTERED", reason: "Agent has no explicit permission record" };
    }
    if (agentPerm) {
      if (!agentPerm.allowedProjects.includes(projectId)) {
        return { decision: "DENY", ruleId: "AGENT_PROJECT_DENIED", reason: "Agent not authorized for project" };
      }
      if (!agentPerm.allowedOperations.includes(operation)) {
        return { decision: "DENY", ruleId: "AGENT_OPERATION_DENIED", reason: "Agent not authorized for operation" };
      }
      if (agentPerm.requiresApprovalFor.includes(operation) && !opRule) {
        decision = "DENY";
        reason = `Operation ${operation} requires explicit approval and no operation rule permits it`;
        ruleId = "APPROVAL_REQUIRED";
      }
    }

    return { decision, ruleId, reason };
  }

  validateCommand(
    executable: string,
    args: ReadonlyArray<string>,
    workingDirectory: string,
    envKeys?: ReadonlyArray<string>,
  ): PolicyEvaluation {
    if (!executable || executable.includes("\0") || hasTraversalSegments(executable)) {
      return { decision: "DENY", ruleId: "INVALID_EXECUTABLE", reason: "Invalid executable path" };
    }
    if (!workingDirectory || hasTraversalSegments(workingDirectory) || hasAlternateDataStream(workingDirectory)) {
      return { decision: "DENY", ruleId: "INVALID_CWD", reason: "Invalid working directory" };
    }

    const normExec = normalizeForCompare(executable);
    const cmdPolicy = this.config.commandPolicies.find(
      (c) => normalizeForCompare(c.executable) === normExec,
    );
    if (!cmdPolicy) {
      return { decision: "DENY", ruleId: "NO_COMMAND_POLICY", reason: "No command policy for executable" };
    }

    if (cmdPolicy.allowedArguments) {
      for (const arg of args) {
        if (!cmdPolicy.allowedArguments.includes(arg)) {
          return {
            decision: "DENY",
            ruleId: "ARGUMENT_NOT_ALLOWED",
            reason: `Argument not allowed: ${arg}`,
          };
        }
      }
    }

    if (
      cmdPolicy.allowedWorkingDirectory &&
      !isPathUnderPrefix(workingDirectory, cmdPolicy.allowedWorkingDirectory)
    ) {
      return {
        decision: "DENY",
        ruleId: "WORKING_DIRECTORY_MISMATCH",
        reason: `Working directory not allowed: ${workingDirectory}`,
      };
    }

    if (envKeys && cmdPolicy.allowedEnvironment) {
      const allowedSet = new Set(cmdPolicy.allowedEnvironment.map((k) => k.toUpperCase()));
      for (const key of envKeys) {
        if (!allowedSet.has(key.toUpperCase())) {
          return {
            decision: "DENY",
            ruleId: "ENV_NOT_ALLOWED",
            reason: `Environment variable not allowed: ${key}`,
          };
        }
      }
    }

    return { decision: "ALLOW", ruleId: cmdPolicy.id, reason: "Command policy satisfied" };
  }

  getConfig(): PolicyEngineConfig {
    return structuredClone(this.config);
  }
}
/**
 * Extended policy engine compatibility type.
 *
 * The previous implementation duplicated policy evaluation and returned ALLOW
 * from tool-specific branches without enforcing the base engine's agent/project
 * permissions. Keep one authoritative default-DENY implementation instead.
 * Actual execution authorization remains the responsibility of ApprovalManager
 * and the operation-specific brokers.
 */
export class PolicyEngineExtended extends PolicyEngine {}
