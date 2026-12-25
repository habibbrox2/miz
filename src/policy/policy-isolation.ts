/**
 * MIZ Cross-Project Policy Isolation.
 *
 * Project-scoped policy configurations, inter-project operation restrictions,
 * shared resource policies, tenant-aware enforcement.
 */

export interface ProjectPolicyScope {
  readonly projectId: string;
  readonly tenantId?: string;
  readonly allowedOperations: ReadonlyArray<string>;
  readonly allowedPaths: ReadonlyArray<string>;
  readonly deniedPaths: ReadonlyArray<string>;
  readonly sharedResources: ReadonlyArray<string>;
}

export interface IsolationCheckResult {
  readonly allowed: boolean;
  readonly reason: string;
  readonly ruleId?: string;
}

export class PolicyIsolation {
  private projects: Map<string, ProjectPolicyScope> = new Map();

  registerProject(scope: ProjectPolicyScope): void {
    if (!scope.projectId?.trim()) throw new Error("Project ID is required");
    if (this.projects.has(scope.projectId)) throw new Error(`Project already registered: ${scope.projectId}`);
    if (!Array.isArray(scope.allowedOperations) || !Array.isArray(scope.allowedPaths) || !Array.isArray(scope.deniedPaths) || !Array.isArray(scope.sharedResources)) throw new Error("Project scope allow/deny lists must be arrays");
    this.projects.set(scope.projectId, {
      ...scope,
      allowedOperations: [...scope.allowedOperations],
      allowedPaths: [...scope.allowedPaths],
      deniedPaths: [...scope.deniedPaths],
      sharedResources: [...scope.sharedResources],
    });
  }

  getProject(projectId: string): ProjectPolicyScope | undefined {
    const scope = this.projects.get(projectId);
    return scope ? { ...scope, allowedOperations: [...scope.allowedOperations], allowedPaths: [...scope.allowedPaths], deniedPaths: [...scope.deniedPaths], sharedResources: [...scope.sharedResources] } : undefined;
  }

  listProjects(): string[] {
    return Array.from(this.projects.keys());
  }

  removeProject(projectId: string): boolean {
    return this.projects.delete(projectId);
  }

  /** Check if an operation is allowed within a project scope. */
  checkOperation(projectId: string, operation: string, target: string): IsolationCheckResult {
    if (!target || target.includes("\0") || target.replace(/\\/g, "/").split("/").some((part) => part === ".." || part === ".")) {
      return { allowed: false, reason: "Invalid or traversing target path", ruleId: "INVALID_TARGET" };
    }
    const scope = this.projects.get(projectId);
    if (!scope) {
      return { allowed: false, reason: `Unknown project: ${projectId}`, ruleId: "UNKNOWN_PROJECT" };
    }
    // Empty allowlists are not a wildcard: policy is default-deny.
    if (scope.allowedOperations.length === 0 || !scope.allowedOperations.includes(operation)) {
      return { allowed: false, reason: `Operation ${operation} not allowed in project ${projectId}`, ruleId: "OPERATION_NOT_ALLOWED" };
    }
    // Denied paths are checked using the same canonical separator/case rules as allowlists.
    const normalize = (value: string) => {
      const slashed = value.replace(/\\/g, "/").replace(/\/+$/, "");
      return process.platform === "win32" ? slashed.toLowerCase() : slashed;
    };
    const normalizedTarget = normalize(target);
    for (const denied of scope.deniedPaths) {
      const normalizedDenied = normalize(denied);
      if (normalizedTarget === normalizedDenied || normalizedTarget.startsWith(`${normalizedDenied}/`)) {
        return { allowed: false, reason: `Path denied in project ${projectId}: ${denied}`, ruleId: "DENIED_PATH" };
      }
    }
    const underAllowed = scope.allowedPaths.some((p) => {
      const prefix = normalize(p);
      return normalizedTarget === prefix || normalizedTarget.startsWith(`${prefix}/`);
    });
    if (!underAllowed) {
      return { allowed: false, reason: `Path not under allowed paths for project ${projectId}`, ruleId: "PATH_NOT_ALLOWED" };
    }
    return { allowed: true, reason: "Operation allowed within project scope" };
  }

  /** Check cross-project access: can project A access resource in project B? */
  checkCrossProjectAccess(sourceProjectId: string, targetProjectId: string, resource: string): IsolationCheckResult {
    if (sourceProjectId === targetProjectId) {
      return this.projects.has(sourceProjectId)
        ? { allowed: true, reason: "Same project" }
        : { allowed: false, reason: `Unknown project: ${sourceProjectId}`, ruleId: "UNKNOWN_PROJECT" };
    }
    const source = this.projects.get(sourceProjectId);
    const target = this.projects.get(targetProjectId);
    if (!source || !target) {
      return { allowed: false, reason: "Unknown project", ruleId: "UNKNOWN_PROJECT" };
    }
    // Tenant isolation: cross-project access requires an explicit matching tenant.
    if (!source.tenantId || !target.tenantId || source.tenantId !== target.tenantId) {
      return { allowed: false, reason: "Cross-tenant or unscoped access denied", ruleId: "TENANT_ISOLATION" };
    }
    // Both projects must explicitly declare the shared resource.
    if (target.sharedResources.includes(resource) && source.sharedResources.includes(resource)) {
      return { allowed: true, reason: "Shared resource access allowed" };
    }
    return { allowed: false, reason: `Cross-project access denied: ${sourceProjectId} -> ${targetProjectId}`, ruleId: "CROSS_PROJECT_DENIED" };
  }

  /** Check if a resource is shared. */
  isSharedResource(projectId: string, resource: string): boolean {
    const scope = this.projects.get(projectId);
    if (!scope) return false;
    return scope.sharedResources.includes(resource);
  }
}

export default PolicyIsolation;
