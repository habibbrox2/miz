/**
 * Unit tests for blueprint validation.
 *
 * Covers valid blueprints, incomplete blueprints, and invalid fields per
 * docs/specifications/blueprint-format.md and the master instruction §6.C.
 */

import { describe, it, expect } from "vitest";
import { validateBlueprint, assertValidBlueprint } from "../../../src/blueprint/validator.js";
import type { Blueprint } from "../../../src/blueprint/schema.js";

function minimalBlueprint(overrides: Partial<Blueprint> = {}) {
  return {
    taskId: "00000000-0000-0000-0000-000000000001",
    projectId: "00000000-0000-0000-0000-000000000002",
    blueprintVersion: "1.0.0",
    objective: "Implement feature X",
    measurableOutcome: "Feature X builds and passes tests",
    scope: ["src/feature.ts"],
    outOfScope: ["docs/"],
    requirements: ["R1: implement X"],
    technicalAssumptions: ["Node 24 available"],
    architecture: "single module",
    filesExpectedToChange: ["src/feature.ts"],
    securityConsiderations: "no secrets in logs",
    implementationSteps: ["step 1"],
    acceptanceCriteria: ["AC1: tests pass"],
    testPlan: "run vitest",
    rollbackStrategy: "revert commit",
    approvalRequirements: [],
    expectedDeliverables: ["src/feature.ts"],
    createdAt: "2026-12-09T00:00:00Z",
    updatedAt: "2026-12-09T00:00:00Z",
    ...overrides,
  } as Blueprint;
}

describe("blueprint validator", () => {
  it("accepts a complete valid blueprint", () => {
    const result = validateBlueprint(minimalBlueprint());
    expect(result.valid).toBe(true);
    expect(result.blueprint).toBeDefined();
  });

  it("rejects a blueprint missing required fields", () => {
    const incomplete = {
      taskId: minimalBlueprint().taskId,
      // objective missing, scope missing, etc.
    } as unknown;
    const result = validateBlueprint(incomplete);
    expect(result.valid).toBe(false);
    expect(result.errors).toBeDefined();
    expect(result.errors!.length).toBeGreaterThan(0);
  });

  it("rejects non-UUID taskId", () => {
    const result = validateBlueprint(minimalBlueprint({ taskId: "not-a-uuid" }));
    expect(result.valid).toBe(false);
  });

  it("rejects plannerInvocations > 1 (usage-limit policy)", () => {
    const result = validateBlueprint(
      minimalBlueprint({ plannerInvocations: 2 }),
    );
    expect(result.valid).toBe(false);
  });

  it("assertValidBlueprint throws on invalid input", () => {
    expect(() => assertValidBlueprint({})).toThrow();
  });

  it("assertValidBlueprint returns the blueprint on valid input", () => {
    const bp = assertValidBlueprint(minimalBlueprint());
    expect(bp.objective).toBe("Implement feature X");
  });
});
