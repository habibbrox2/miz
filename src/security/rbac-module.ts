/**
 * MIZ Role-Based Access Control (RBAC) Module.
 *
 * Role definition and hierarchy, permission assignment and revocation,
 * role-based policy evaluation, service account support.
 */

export type Permission = string;

export interface Role {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly parentRoleId?: string;
  readonly permissions: ReadonlySet<Permission>;
  readonly isServiceAccount: boolean;
}

export interface RoleAssignment {
  readonly subjectId: string;
  readonly roleId: string;
  readonly grantedBy: string;
  readonly grantedAt: string;
  readonly expiresAt?: string;
  readonly revoked: boolean;
  readonly revokedBy?: string;
}

export interface RBACConfig {
  readonly roles: ReadonlyArray<Role>;
  readonly assignments: ReadonlyArray<RoleAssignment>;
}

export class RBACModule {
  private roles: Map<string, Role> = new Map();
  private assignments: Map<string, RoleAssignment[]> = new Map();

  constructor(config?: RBACConfig) {
    if (!config) return;
    for (const role of config.roles) {
      if (!role.id?.trim() || !role.name?.trim() || this.roles.has(role.id)) throw new Error("Role id/name must be non-empty and unique");
      this.roles.set(role.id, { ...role, permissions: new Set(role.permissions) });
    }
    for (const role of this.roles.values()) {
      if (role.parentRoleId && !this.roles.has(role.parentRoleId)) throw new Error(`Unknown parent role: ${role.parentRoleId}`);
      const visited = new Set<string>();
      let current: Role | undefined = role;
      while (current) {
        if (visited.has(current.id)) throw new Error(`Role hierarchy cycle detected at ${current.id}`);
        visited.add(current.id);
        current = current.parentRoleId ? this.roles.get(current.parentRoleId) : undefined;
      }
    }
    for (const assignment of config.assignments) {
      this.validateAssignment(assignment);
      const list = this.assignments.get(assignment.subjectId) ?? [];
      list.push({ ...assignment });
      this.assignments.set(assignment.subjectId, list);
    }
  }

  private validateAssignment(assignment: RoleAssignment): void {
    if (!assignment.subjectId?.trim() || !assignment.grantedBy?.trim() || !this.roles.has(assignment.roleId)) {
      throw new Error("Role assignment requires a subject, granting principal and known role");
    }
    if (!Number.isFinite(Date.parse(assignment.grantedAt))) throw new Error("Role assignment grantedAt must be a valid timestamp");
    if (assignment.expiresAt && !Number.isFinite(Date.parse(assignment.expiresAt))) throw new Error("Role assignment expiresAt must be a valid timestamp");
  }

  /** Define a new role. */
  defineRole(role: Role): void {
    if (!role.id?.trim() || !role.name?.trim() || !(role.permissions instanceof Set)) throw new Error("Role id, name and permission Set are required");
    if (this.roles.has(role.id)) {
      throw new Error(`Role already defined: ${role.id}`);
    }
    // Validate parent exists
    if (role.parentRoleId && !this.roles.has(role.parentRoleId)) {
      throw new Error(`Unknown parent role: ${role.parentRoleId}`);
    }
    this.roles.set(role.id, { ...role, permissions: new Set(role.permissions) });
  }

  /** Get a role by id. */
  getRole(roleId: string): Role | undefined {
    const role = this.roles.get(roleId);
    return role ? { ...role, permissions: new Set(role.permissions) } : undefined;
  }

  /** List all roles (defensive copies). */
  listRoles(): Role[] {
    return Array.from(this.roles.values(), (role) => ({ ...role, permissions: new Set(role.permissions) }));
  }

  /** Remove a role (fails if children exist). */
  removeRole(roleId: string): boolean {
    // Check for child roles
    for (const r of this.roles.values()) {
      if (r.parentRoleId === roleId) return false;
    }
    return this.roles.delete(roleId);
  }

  /** Assign a role to a subject. */
  assignRole(assignment: RoleAssignment): void {
    this.validateAssignment(assignment);
    const role = this.roles.get(assignment.roleId);
    if (!role) throw new Error(`Unknown role: ${assignment.roleId}`);
    const list = this.assignments.get(assignment.subjectId) ?? [];
    // Prevent duplicate active assignment
    if (list.some((a) => a.roleId === assignment.roleId && !a.revoked)) {
      throw new Error(`Role ${assignment.roleId} already assigned to ${assignment.subjectId}`);
    }
    list.push({ ...assignment });
    this.assignments.set(assignment.subjectId, list);
  }

  /** Revoke a role assignment. */
  revokeRole(subjectId: string, roleId: string, revokedBy: string): boolean {
    const list = this.assignments.get(subjectId);
    if (!list) return false;
    const idx = list.findIndex((a) => a.roleId === roleId && !a.revoked);
    if (idx === -1) return false;
    if (!revokedBy.trim()) throw new Error("Revoking principal is required");
    const original = list[idx];
    list[idx] = { ...original, revoked: true, revokedBy };
    return true;
  }

  /** Get effective permissions for a subject (including inherited). */
  getEffectivePermissions(subjectId: string, now: Date = new Date()): Set<Permission> {
    const perms = new Set<Permission>();
    if (!Number.isFinite(now.getTime())) return perms;
    const assignments = this.assignments.get(subjectId) ?? [];
    for (const a of assignments) {
      if (a.revoked) continue;
      if (a.expiresAt) {
        const expiresAt = Date.parse(a.expiresAt);
        if (!Number.isFinite(expiresAt) || expiresAt <= now.getTime()) continue;
      }
      this.collectPermissions(a.roleId, perms, new Set());
    }
    return perms;
  }

  private collectPermissions(roleId: string, perms: Set<Permission>, visited: Set<string>): void {
    if (visited.has(roleId)) return; // cycle protection
    visited.add(roleId);
    const role = this.roles.get(roleId);
    if (!role) return;
    for (const p of role.permissions) perms.add(p);
    if (role.parentRoleId) this.collectPermissions(role.parentRoleId, perms, visited);
  }

  /** Check if subject has a permission. */
  hasPermission(subjectId: string, permission: Permission, now?: Date): boolean {
    return this.getEffectivePermissions(subjectId, now).has(permission);
  }

  /** Check if subject has any of the given permissions. */
  hasAnyPermission(subjectId: string, permissions: Permission[], now?: Date): boolean {
    const effective = this.getEffectivePermissions(subjectId, now);
    return permissions.some((p) => effective.has(p));
  }

  /** Check if subject has all of the given permissions. */
  hasAllPermissions(subjectId: string, permissions: Permission[], now?: Date): boolean {
    const effective = this.getEffectivePermissions(subjectId, now);
    return permissions.every((p) => effective.has(p));
  }

  /** Get roles assigned to a subject. */
  getSubjectRoles(subjectId: string, now?: Date): Role[] {
    const nowDate = now ?? new Date();
    if (!Number.isFinite(nowDate.getTime())) return [];
    const assignments = this.assignments.get(subjectId) ?? [];
    const roleIds = new Set<string>();
    for (const a of assignments) {
      if (a.revoked) continue;
      if (a.expiresAt) {
        const expiresAt = Date.parse(a.expiresAt);
        if (!Number.isFinite(expiresAt) || expiresAt <= nowDate.getTime()) continue;
      }
      roleIds.add(a.roleId);
    }
    return Array.from(roleIds).map((id) => this.getRole(id)).filter((role): role is Role => Boolean(role));
  }

  /** Check if subject is a service account. */
  isServiceAccount(subjectId: string): boolean {
    const roles = this.getSubjectRoles(subjectId);
    return roles.some((r) => r.isServiceAccount);
  }
}

export default RBACModule;
