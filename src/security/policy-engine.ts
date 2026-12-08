/**
 * SpecWeft policy engine.
 *
 * Default-DENY allowlist enforcement per docs/specifications/complete-mvp-implementation-master-instruction.md §6.G (§300-312):
 * project allowlists, path restrictions, excluded paths, operation restrictions,
 * command policies, agent permissions, approval validation, session expiry,
 * task cancellation. Default policy: DENY.
 */

import {
  DEFAULT_POLICY_DECISION,
} from "./policy-types.js";
import type {
  AgentPermission,
  PolicyEngineConfig,
  PolicyEvaluation,
  OperationType,
} from "./policy-types.js";

/**
 * Resolve a path to its canonical absolute form and check traversal/device links.
 * This is a read-only validation helper; the OS boundary enforces at the process level.
 */
export function canonicalizePath(path: string): string {
  // Normalize separators and reject obvious traversal/device patterns.
  const normalized = path.replace(/\\/g, "/");
  if (/^\w:[\/\\]/i.test(normalized)) {
    // Windows absolute path (drive letter) - allowed but must be under allowlist
    return normalized;
  }
  if (normalized.startsWith("/") || normalized.startsWith("\\\\")) {
    return normalized;
  }
  // Relative paths are resolved against cwd by callers; here we reject as ambiguous.
  throw new Error(`Ambiguous or relative path: ${path}`);
}

export function hasTraversalSegments(path: string): boolean {
  const parts = path.replace(/\\/g, "/").split("/");
  return parts.includes("..") || parts.includes(".");
}

export function isDevicePath(path: string): boolean {
  return /^\\\\\?\\|^\\\\\.\\|^COM[0-9]|^LPT[0-9]|^CON$|^NUL$|^PRN$/i.test(path);
}

export class PolicyEngine {
  private config: PolicyEngineConfig;

  constructor(config: PolicyEngineConfig) {
    this.config = config;
  }

  /**
   * Evaluate whether an operation is allowed under the current policy.
   * Default: DENY.
   */
  evaluate(
    operation: OperationType,
    target: string,
    agent: AgentPermission["agent"],
    projectId: string,
  ): PolicyEvaluation {
    // 1. Default deny
    let decision: PolicyEvaluation["decision"] = DEFAULT_POLICY_DECISION;
    let reason = `Default deny for operation ${operation}`;
    let ruleId: string | undefined;

    // 2. Check excluded paths first (exclusions override allowlists)
    try {
      const canonical = canonicalizePath(target);
      if (isDevicePath(canonical)) {
        return { decision: "DENY", ruleId: "EXCLUDED_DEVICE_PATH", reason: "Device path rejected" };
      }
      if (hasTraversalSegments(canonical)) {
        return { decision: "DENY", ruleId: "EXCLUDED_TRAVERSAL", reason: "Path traversal rejected" };
      }
      for (const excluded of this.config.excludedPaths) {
        if (canonical.startsWith(excluded.path)) {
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

    // 3. Check project allowlist
    const inAllowlist = this.config.projectAllowlist.some((entry) => {
      try {
        return target.startsWith(entry.pathPrefix);
      } catch {
        return false;
      }
    });
    if (!inAllowlist) {
      return { decision: "DENY", ruleId: "NOT_IN_ALLOWLIST", reason: "Target outside project allowlist" };
    }

    // 4. Check operation rules
    const opRule = this.config.operationRules.find((r) => r.operation === operation && r.enabled);
    if (opRule) {
      decision = opRule.effect;
      reason = opRule.reason;
      ruleId = opRule.id;
    }

    // 5. Check agent permission for this operation
    const agentPerm = this.config.agentPermissions.find((p) => p.agent === agent);
    if (agentPerm) {
      if (!agentPerm.allowedProjects.includes(projectId)) {
        return { decision: "DENY", ruleId: "AGENT_PROJECT_DENIED", reason: "Agent not authorized for project" };
      }
      if (!agentPerm.allowedOperations.includes(operation)) {
        return { decision: "DENY", ruleId: "AGENT_OPERATION_DENIED", reason: "Agent not authorized for operation" };
      }
      // If agent requires approval for this operation, the approval layer enforces it.
      // The policy engine does not DENY here; the operation rule's decision stands.
      if (agentPerm.requiresApprovalFor.includes(operation) && !opRule) {
        decision = "DENY";
        reason = `Operation ${operation} requires explicit approval and no operation rule permits it`;
        ruleId = "APPROVAL_REQUIRED";
      }
    }

    return { decision, ruleId, reason };
  }

  /** Validate a command policy: executable, args, working directory, environment. */
  validateCommand(
    executable: string,
    args: ReadonlyArray<string>,
    workingDirectory: string,
  ): PolicyEvaluation {
    const cmdPolicy = this.config.commandPolicies.find((c) => c.executable === executable);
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

    if (cmdPolicy.allowedWorkingDirectory && workingDirectory !== cmdPolicy.allowedWorkingDirectory) {
      return {
        decision: "DENY",
        ruleId: "WORKING_DIRECTORY_MISMATCH",
        reason: `Working directory not allowed: ${workingDirectory}`,
      };
    }

    return { decision: "ALLOW", ruleId: cmdPolicy.id, reason: "Command policy satisfied" };
  }

  getConfig(): PolicyEngineConfig {
    return this.config;
  }
}
