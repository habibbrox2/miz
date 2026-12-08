/**
 * Blueprint validation.
 *
 * Rejects incomplete or invalid blueprints before implementation, per
 * docs/specifications/complete-mvp-implementation-master-instruction.md §6.C (§244-247).
 */

import { BlueprintSchema, type Blueprint } from "./schema.js";

/** Result of validating a blueprint. */
export interface ValidationResult {
  readonly valid: boolean;
  readonly blueprint?: Blueprint;
  readonly errors?: ReadonlyArray<string>;
}

/**
 * Validate an unknown value against the blueprint schema.
 * Returns a ValidationResult; never throws on invalid input.
 */
export function validateBlueprint(input: unknown): ValidationResult {
  const parsed = BlueprintSchema.safeParse(input);
  if (!parsed.success) {
    const errors = parsed.error.errors.map(
      (e) => `${e.path.join(".") || "<root>"}: ${e.message}`,
    );
    return { valid: false, errors };
  }
  return { valid: true, blueprint: parsed.data };
}

/**
 * Assert that a blueprint is valid. Throws if invalid — intended for internal
 * use where a valid blueprint is a precondition for continuing.
 */
export function assertValidBlueprint(input: unknown): Blueprint {
  const result = validateBlueprint(input);
  if (!result.valid || !result.blueprint) {
    throw new Error(
      `Invalid blueprint: ${result.errors?.join("; ") ?? "unknown error"}`,
    );
  }
  return result.blueprint;
}
