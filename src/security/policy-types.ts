/**
 * Made in Zinjira policy engine types.
 *
 * Per docs/specifications/complete-mvp-implementation-master-instruction.md §6.G:
 * project allowlists, path restrictions, excluded paths, operation restrictions,
 * command policies, agent permissions, approval validation, session expiry,
 * task cancellation. Default policy: DENY.
 */

export type OperationType =
  | "file.write"
  | "file.move"
  | "terminal.execute"
  | "git.commit"
  | "git.push"
  | "git.merge"
  | "git.remote.change"
  | "network.egress"
  | "file.delete";

export type PolicyDecision = "ALLOW" | "DENY";

export interface PolicyRule {
  readonly id: string;
  readonly operation: OperationType;
  readonly effect: PolicyDecision;
  /** Human-readable reason for audit. */
  readonly reason: string;
  readonly enabled: boolean;
}

export interface PathAllowlistEntry {
  readonly id: string;
  /** Canonical absolute path prefix that is authorized. */
  readonly pathPrefix: string;
  readonly description?: string;
}

export interface ExcludedPathEntry {
  readonly id: string;
  /** Canonical absolute path that is never authorized, even if under an allowlist. */
  readonly path: string;
  readonly reason: string;
}

export interface CommandPolicy {
  readonly id: string;
  /** Exact executable identity (canonical absolute path or trusted name). */
  readonly executable: string;
  readonly allowedArguments?: ReadonlyArray<string>;
  readonly allowedWorkingDirectory?: string;
  readonly allowedEnvironment?: ReadonlyArray<string>; // env var names allowed through
  readonly timeoutMs?: number;
  readonly maxMemoryMB?: number;
  readonly maxCpuPercent?: number;
}

export interface AgentPermission {
  readonly agent: "opencode" | "codex" | "claude";
  readonly allowedOperations: ReadonlyArray<OperationType>;
  readonly allowedProjects: ReadonlyArray<string>; // project IDs
  readonly requiresApprovalFor: ReadonlyArray<OperationType>;
}

export interface SessionPolicy {
  readonly sessionId: string;
  readonly expiresAt: string; // ISO timestamp
  readonly revoked: boolean;
}

export interface PolicyEngineConfig {
  readonly defaultDecision: PolicyDecision;
  readonly projectAllowlist: ReadonlyArray<PathAllowlistEntry>;
  readonly excludedPaths: ReadonlyArray<ExcludedPathEntry>;
  readonly operationRules: ReadonlyArray<PolicyRule>;
  readonly commandPolicies: ReadonlyArray<CommandPolicy>;
  readonly agentPermissions: ReadonlyArray<AgentPermission>;
  readonly sessionExpiryMs: number;
}

export interface PolicyEvaluation {
  readonly decision: PolicyDecision;
  readonly ruleId?: string;
  readonly reason: string;
}

export const DEFAULT_POLICY_DECISION: PolicyDecision = "DENY";
