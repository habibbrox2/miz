/**
 * Unit tests for the Made in Zinjira policy engine.
 *
 * Covers default-DENY, allowlist, exclusions, traversal, device paths,
 * operation rules, and agent permissions.
 */

import { describe, it, expect } from "vitest";
import { PolicyEngine } from "../../../src/security/policy-engine.js";
import type { PolicyEngineConfig } from "../../../src/security/policy-types.js";

function makeConfig(overrides: Partial<PolicyEngineConfig> = {}): PolicyEngineConfig {
  return {
    defaultDecision: "DENY",
    projectAllowlist: [
      { id: "allow_1", pathPrefix: "F:/Development/Tools/SpecWeft", description: "SpecWeft project" },
    ],
    excludedPaths: [
      { id: "excl_1", path: "F:/Development/Tools/SpecWeft/secrets", reason: "Secrets directory" },
    ],
    operationRules: [],
    commandPolicies: [],
    agentPermissions: [
      {
        agent: "opencode",
        allowedOperations: ["file.write", "terminal.execute"],
        allowedProjects: ["proj_1"],
        requiresApprovalFor: ["file.write", "terminal.execute"],
      },
    ],
    sessionExpiryMs: 3600_000,
    ...overrides,
  };
}

describe("policy engine", () => {
  it("denies by default", () => {
    const engine = new PolicyEngine(makeConfig());
    const result = engine.evaluate("file.write", "F:/Development/Tools/SpecWeft/src/foo.ts", "opencode", "proj_1");
    expect(result.decision).toBe("DENY");
  });

  it("allows when an operation rule permits", () => {
    const engine = new PolicyEngine(
      makeConfig({
        operationRules: [
          {
            id: "rule_1",
            operation: "file.write",
            effect: "ALLOW",
            reason: "File writes allowed in project",
            enabled: true,
          },
        ],
      }),
    );
    const result = engine.evaluate("file.write", "F:/Development/Tools/SpecWeft/src/foo.ts", "opencode", "proj_1");
    expect(result.decision).toBe("ALLOW");
  });

  it("denies path traversal", () => {
    const engine = new PolicyEngine(
      makeConfig({
        operationRules: [
          { id: "rule_1", operation: "file.write", effect: "ALLOW", reason: "ok", enabled: true },
        ],
      }),
    );
    const result = engine.evaluate("file.write", "F:/Development/Tools/SpecWeft/../outside/foo.ts", "opencode", "proj_1");
    expect(result.decision).toBe("DENY");
  });

  it("denies excluded paths", () => {
    const engine = new PolicyEngine(
      makeConfig({
        operationRules: [
          { id: "rule_1", operation: "file.write", effect: "ALLOW", reason: "ok", enabled: true },
        ],
      }),
    );
    const result = engine.evaluate("file.write", "F:/Development/Tools/SpecWeft/secrets/key.txt", "opencode", "proj_1");
    expect(result.decision).toBe("DENY");
  });

  it("denies device paths", () => {
    const engine = new PolicyEngine(
      makeConfig({
        operationRules: [
          { id: "rule_1", operation: "file.write", effect: "ALLOW", reason: "ok", enabled: true },
        ],
      }),
    );
    const result = engine.evaluate("file.write", "\\\\.\\NUL", "opencode", "proj_1");
    expect(result.decision).toBe("DENY");
  });

  it("denies targets outside allowlist", () => {
    const engine = new PolicyEngine(makeConfig());
    const result = engine.evaluate("file.write", "C:/Windows/System32/evil.exe", "opencode", "proj_1");
    expect(result.decision).toBe("DENY");
  });

  it("denies agent not authorized for operation", () => {
    const engine = new PolicyEngine(
      makeConfig({
        operationRules: [
          { id: "rule_1", operation: "file.write", effect: "ALLOW", reason: "ok", enabled: true },
        ],
        agentPermissions: [
          {
            agent: "codex",
            allowedOperations: ["terminal.execute"],
            allowedProjects: ["proj_1"],
            requiresApprovalFor: ["terminal.execute"],
          },
        ],
      }),
    );
    const result = engine.evaluate("file.write", "F:/Development/Tools/SpecWeft/src/foo.ts", "codex", "proj_1");
    expect(result.decision).toBe("DENY");
  });

  it("validates command policy", () => {
    const engine = new PolicyEngine(
      makeConfig({
        commandPolicies: [
          {
            id: "cmd_1",
            executable: "node",
            allowedArguments: ["--version"],
            allowedWorkingDirectory: "F:/Development/Tools/SpecWeft",
          },
        ],
      }),
    );
    const ok = engine.validateCommand("node", ["--version"], "F:/Development/Tools/SpecWeft");
    expect(ok.decision).toBe("ALLOW");

    const badArg = engine.validateCommand("node", ["--evil"], "F:/Development/Tools/SpecWeft");
    expect(badArg.decision).toBe("DENY");

    const badDir = engine.validateCommand("node", ["--version"], "C:/Windows");
    expect(badDir.decision).toBe("DENY");

    const unknown = engine.validateCommand("evil.exe", [], "F:/Development/Tools/SpecWeft");
    expect(unknown.decision).toBe("DENY");
  });
});
