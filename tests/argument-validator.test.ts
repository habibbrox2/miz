import { describe, expect, it } from "vitest";
import {
  ArgumentValidator,
  createArgumentValidator,
  defaultArgumentValidator,
} from "../src/argument-validator.js";
import type { ApprovalClass } from "../src/security/approval-types.js";

describe("ArgumentValidator", () => {
  it("initializes the default validator and registers all approval tools", () => {
    expect(defaultArgumentValidator).toBeInstanceOf(ArgumentValidator);
    expect(defaultArgumentValidator.getToolNames()).toHaveLength(9);
    expect(defaultArgumentValidator.hasTool("file.write")).toBe(true);
    expect(defaultArgumentValidator.hasTool("terminal.execute")).toBe(true);
    expect(defaultArgumentValidator.hasTool("not-a-tool" as ApprovalClass)).toBe(false);
  });

  it("rejects missing required arguments", async () => {
    const result = await defaultArgumentValidator.validate("file.write", {});
    expect(result.valid).toBe(false);
    expect(result.approved).toBe(false);
    expect(result.riskScore).toBeGreaterThanOrEqual(80);
  });

  it("validates complete schema-required arguments without claiming execution approval", async () => {
    const validator = createArgumentValidator();
    const result = await validator.validate("terminal.execute", {
      command: "node",
      workingDirectory: "F:/workspace",
    });
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
    // Schema validity is not an execution approval.
    expect(result.approved).toBe(false);
  });

  it("validates individual fields and rejects wrong types", () => {
    const valid = defaultArgumentValidator.validateField("file.write", "target", "F:/workspace/a.txt");
    const invalid = defaultArgumentValidator.validateField("file.write", "target", 123);
    expect(valid.valid).toBe(true);
    expect(invalid.valid).toBe(false);
    expect(invalid.riskScore).toBeGreaterThanOrEqual(80);
  });

  it("accepts valid array arguments and rejects malformed array items", async () => {
    const validator = createArgumentValidator();
    const valid = await validator.validate("git.commit", { message: "test", files: ["src/index.ts"] });
    const invalid = await validator.validate("git.commit", { message: "test", files: [42] });
    expect(valid.valid).toBe(true);
    expect(invalid.valid).toBe(false);
  });

  it("batch-validates inputs", async () => {
    const validator = createArgumentValidator();
    const results = await validator.batchValidate("git.push", [{ remote: "origin" }, {}]);
    expect(results).toHaveLength(2);
    expect(results[0].valid).toBe(true);
    expect(results[1].valid).toBe(false);
  });

  it("does not expose mutable cache entries and rejects unserializable arguments", async () => {
    const validator = createArgumentValidator();
    const args = { command: "node", workingDirectory: "F:/workspace" };
    const first = await validator.validate("terminal.execute", args);
    expect(first.valid).toBe(true);
    first.valid = false;
    first.approved = true;
    const second = await validator.validate("terminal.execute", args);
    expect(second.valid).toBe(true);
    expect(second.approved).toBe(false);

    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    const invalid = await validator.validate("terminal.execute", cyclic);
    expect(invalid.valid).toBe(false);
    expect(invalid.approved).toBe(false);
  });
});
