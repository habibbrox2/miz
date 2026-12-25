import { describe, expect, it } from "vitest";
import { IdentityProvider } from "../../../src/identity/identity-provider.js";
import { PolicyIsolation } from "../../../src/policy/policy-isolation.js";
import { DisasterRecovery } from "../../../src/recovery/disaster-recovery.js";
import { EnterprisePolicyEngine } from "../../../src/security/enterprise-policy.js";
import { PolicyEvaluationBroker } from "../../../src/security/broker-approval.js";
import { PolicyEngineExtended } from "../../../src/security/policy-engine.js";
import { RBACModule } from "../../../src/security/rbac-module.js";
import type { PolicyEngineConfig } from "../../../src/security/policy-types.js";

function policyConfig(overrides: Partial<PolicyEngineConfig> = {}): PolicyEngineConfig {
  return {
    defaultDecision: "DENY",
    projectAllowlist: [{ id: "p1", pathPrefix: "F:/workspace" }],
    excludedPaths: [],
    operationRules: [{ id: "allow-write", operation: "file.write", effect: "ALLOW", reason: "approved by policy", enabled: true }],
    commandPolicies: [],
    agentPermissions: [{
      agent: "opencode",
      allowedOperations: ["file.write"],
      allowedProjects: ["project-1"],
      requiresApprovalFor: ["file.write"],
    }],
    sessionExpiryMs: 3600000,
    ...overrides,
  };
}

describe("Security regression tests", () => {
  it("keeps the extended policy engine on the default-DENY base evaluator", () => {
    const noRules = new PolicyEngineExtended(policyConfig({ operationRules: [] }));
    expect(noRules.evaluate("file.write", "F:/workspace/a.txt", "opencode", "project-1").decision).toBe("DENY");

    const wrongProject = new PolicyEngineExtended(policyConfig());
    expect(wrongProject.evaluate("file.write", "F:/workspace/a.txt", "opencode", "other-project").decision).toBe("DENY");

    const allowed = new PolicyEngineExtended(policyConfig());
    expect(allowed.evaluate("file.write", "F:/workspace/a.txt", "opencode", "project-1").decision).toBe("ALLOW");

    const unregisteredAgent = new PolicyEngineExtended(policyConfig({ agentPermissions: [] }));
    expect(unregisteredAgent.evaluate("file.write", "F:/workspace/a.txt", "opencode", "project-1").decision).toBe("DENY");

    const denyOverridesAllow = new PolicyEngineExtended(policyConfig({
      operationRules: [
        { id: "allow-first", operation: "file.write", effect: "ALLOW", reason: "allow", enabled: true },
        { id: "deny-second", operation: "file.write", effect: "DENY", reason: "deny wins", enabled: true },
      ],
    }));
    expect(denyOverridesAllow.evaluate("file.write", "F:/workspace/a.txt", "opencode", "project-1").decision).toBe("DENY");
  });

  it("does not allow a stateless broker response to grant execution", () => {
    const request = PolicyEvaluationBroker.createApprovalRequest(
      "file.write",
      "F:/workspace/a.txt",
      "F:/workspace",
      "opencode",
      "write file",
      { decision: "ALLOW", ruleId: "policy", reason: "policy eligible" },
      "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "absent",
    );
    const approved = {
      approved: true,
      reason: "user approved",
      policyEvaluation: request.policyEvaluation,
      timestamp: new Date().toISOString(),
      nonce: request.nonce,
    };
    expect(PolicyEvaluationBroker.processDecision(approved, request).decision).toBe("DENY");
    expect(PolicyEvaluationBroker.processDecision({ ...approved, nonce: "wrong" }, request).decision).toBe("DENY");
    const deniedRequest = { ...request, policyEvaluation: { decision: "DENY" as const, reason: "blocked" } };
    expect(PolicyEvaluationBroker.processDecision(approved, deniedRequest).decision).toBe("DENY");
  });

  it("fails closed without a verifier and binds sessions to verified token subjects", () => {
    const provider = { id: "oidc", name: "Test OIDC", protocol: "oidc" as const, issuer: "https://issuer.example", enabled: true };
    const unverified = new IdentityProvider();
    unverified.registerProvider(provider);
    expect(unverified.validateToken("oidc", "arbitrary-token").valid).toBe(false);
    expect(() => unverified.createSession("subject", "oidc", 60000, "arbitrary-token")).toThrow("Cryptographic token verification is not configured");

    const identity = new IdentityProvider((_provider, token) => ({
      valid: token === "verified-token",
      subject: "subject",
      issuer: "https://issuer.example",
      expiresAt: new Date(Date.now() + 60000).toISOString(),
    }));
    identity.registerProvider(provider);
    const session = identity.createSession("subject", "oidc", 30000, "verified-token");
    expect(identity.validateSession(session.sessionId)).toBe(true);
    expect(identity.validateSession(session.sessionId, new Date(Date.now() + 120000))).toBe(false);
    expect(() => identity.createSession("other-subject", "oidc", 30000, "verified-token")).toThrow("Token subject mismatch");
  });

  it("does not mark backups verified without injected storage verification", () => {
    const digestA = `sha256:${"a".repeat(64)}`;
    const digestB = `sha256:${"b".repeat(64)}`;
    const unverified = new DisasterRecovery();
    const record = unverified.createBackup("snapshot", 1024, digestA);
    expect(unverified.verifyBackup(record.id)).toBe(false);
    expect(unverified.getBackup(record.id)?.verified).toBe(false);
    expect(() => unverified.createRecoveryPoint(record.id, "restore point")).toThrow("verified backup");

    const verified = new DisasterRecovery(
      (backup) => backup.checksum === digestB,
      () => true,
    );
    const validRecord = verified.createBackup("snapshot", 1024, digestB);
    expect(verified.verifyBackup(validRecord.id)).toBe(true);
    expect(verified.createRecoveryPoint(validRecord.id, "restore point").backupId).toBe(validRecord.id);
    expect(verified.replicateToRegion(validRecord.id, "region-2")?.verified).toBe(false);
  });

  it("rejects malformed and ignores expired RBAC assignments", () => {
    const role = { id: "reader", name: "Reader", permissions: new Set(["read"]), isServiceAccount: false };
    expect(() => new RBACModule({
      roles: [role],
      assignments: [
        { subjectId: "user-1", roleId: "reader", grantedBy: "admin", grantedAt: new Date().toISOString(), expiresAt: "not-a-date", revoked: false },
      ],
    })).toThrow("expiresAt");

    const rbac = new RBACModule({
      roles: [role],
      assignments: [
        { subjectId: "user-1", roleId: "reader", grantedBy: "admin", grantedAt: new Date(Date.now() - 60000).toISOString(), expiresAt: new Date(Date.now() - 1000).toISOString(), revoked: false },
      ],
    });
    expect(rbac.hasPermission("user-1", "read")).toBe(false);
  });

  it("defaults project isolation to deny and requires bilateral shared-resource declarations", () => {
    const isolation = new PolicyIsolation();
    isolation.registerProject({ projectId: "a", tenantId: "tenant-1", allowedOperations: [], allowedPaths: [], deniedPaths: [], sharedResources: ["db"] });
    isolation.registerProject({ projectId: "b", tenantId: "tenant-1", allowedOperations: ["read"], allowedPaths: ["F:/workspace"], deniedPaths: [], sharedResources: [] });
    expect(isolation.checkOperation("a", "read", "F:/workspace/a.txt").allowed).toBe(false);
    expect(isolation.checkOperation("b", "read", "F:/workspace/../outside.txt").allowed).toBe(false);
    expect(isolation.checkCrossProjectAccess("a", "b", "db").allowed).toBe(false);
  });

  it("enforces project identity, tenant isolation and conditional DENY precedence", () => {
    const enterprise = new EnterprisePolicyEngine();
    const base = {
      ...policyConfig(),
      version: "1.0.0",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    enterprise.registerTenant({
      ...base,
      tenantId: "tenant-1",
      conditionalRules: [
        { id: "conditional-allow", operation: "file.write", effect: "ALLOW", reason: "conditional allow", enabled: true },
        { id: "conditional-deny", operation: "file.write", effect: "DENY", reason: "deny wins", enabled: true },
      ],
    });
    enterprise.registerTenant({
      ...base,
      tenantId: "tenant-2",
      parentTenantId: "tenant-1",
      conditionalRules: [],
    });
    const missingProject = enterprise.evaluate("tenant-1", "file.write", "F:/workspace/a.txt", "F:/workspace", "opencode");
    const denied = enterprise.evaluate("tenant-1", "file.write", "F:/workspace/a.txt", "F:/workspace", "opencode", { projectId: "project-1" });
    expect(missingProject.decision).toBe("DENY");
    expect(denied.decision).toBe("DENY");
    expect(enterprise.checkTenantIsolation("tenant-2", "tenant-1")).toBe(false);
    expect(enterprise.checkTenantIsolation("tenant-1", "tenant-1")).toBe(true);

    const current = enterprise.getTenant("tenant-1");
    expect(current).toBeDefined();
    if (current) {
      const updated = {
        defaultDecision: current.defaultDecision,
        projectAllowlist: current.projectAllowlist,
        excludedPaths: current.excludedPaths,
        operationRules: current.operationRules,
        commandPolicies: current.commandPolicies,
        agentPermissions: current.agentPermissions,
        sessionExpiryMs: current.sessionExpiryMs,
        version: "1.0.1",
        parentTenantId: current.parentTenantId,
        conditionalRules: current.conditionalRules,
        updatedAt: new Date().toISOString(),
      };
      expect(enterprise.updateTenantPolicy("tenant-1", updated, "test update")).toBe("1.0.1");
      expect(enterprise.rollback("tenant-1", "1.0.0")).toBe(true);
      expect(enterprise.getTenant("tenant-1")?.version).toBe("1.0.2");
    }
  });
});
