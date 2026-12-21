/**
 * Made in Zinjira blueprint generator and markdown renderer.
 *
 * Generates machine-readable blueprints validated against BlueprintSchema,
 * computes deterministic content hashes, and renders blueprint.md per
 * docs/specifications/blueprint-format.md.
 */

import crypto from "node:crypto";
import { BlueprintSchema, type Blueprint } from "./schema.js";
import { validateBlueprint, type ValidationResult } from "./validator.js";
import type { TaskImport } from "../core/persistence.js";

export interface GenerateBlueprintInput {
  readonly task: Pick<TaskImport, "id" | "projectId" | "title" | "description" | "classification" | "plannerInvocations">;
  readonly blueprintVersion?: string;
  readonly objective?: string;
  readonly measurableOutcome?: string;
  readonly scope?: string[];
  readonly outOfScope?: string[];
  readonly requirements?: string[];
  readonly technicalAssumptions?: string[];
  readonly architecture?: string;
  readonly filesExpectedToChange?: string[];
  readonly securityConsiderations?: string;
  readonly implementationSteps?: string[];
  readonly acceptanceCriteria?: string[];
  readonly testPlan?: string;
  readonly rollbackStrategy?: string;
  readonly approvalRequirements?: Array<{
    operation: "file.write" | "terminal.execute";
    target: string;
    reason: string;
  }>;
  readonly expectedDeliverables?: string[];
}

/** Normalize non-UUID IDs (e.g. task_...) into deterministic UUIDv5-like format if needed for schema validation. */
export function toDeterministicUuid(id: string): string {
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return id;
  }
  const hash = crypto.createHash("sha256").update(id).digest("hex");
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

export function computeBlueprintHash(blueprint: Omit<Blueprint, "contentHash">): string {
  const canonical = JSON.stringify(blueprint);
  return `sha256:${crypto.createHash("sha256").update(canonical, "utf8").digest("hex")}`;
}

export function generateBlueprint(input: GenerateBlueprintInput): {
  blueprint: Blueprint;
  contentHash: string;
  validation: ValidationResult;
} {
  const now = new Date().toISOString();
  const base = {
    taskId: toDeterministicUuid(input.task.id),
    projectId: toDeterministicUuid(input.task.projectId),
    blueprintVersion: input.blueprintVersion ?? "1.0.0",
    objective: input.objective ?? input.task.title,
    measurableOutcome:
      input.measurableOutcome ??
      `Task "${input.task.title}" implemented, verified with passing automated checks, and reported.`,
    scope:
      input.scope && input.scope.length > 0
        ? input.scope
        : [input.task.description],
    outOfScope: input.outOfScope ?? ["Unapproved changes outside project root", "Git push/merge without explicit approval"],
    requirements:
      input.requirements && input.requirements.length > 0
        ? input.requirements
        : [input.task.description],
    technicalAssumptions: input.technicalAssumptions ?? [
      "Isolated task workspace under runtime/tasks/<taskId>",
      "Default-DENY policy with single-use explicit approvals",
    ],
    architecture:
      input.architecture ??
      `Made in Zinjira task classification=${input.task.classification}; OpenCode primary implementer with brokered approvals.`,
    filesExpectedToChange:
      input.filesExpectedToChange && input.filesExpectedToChange.length > 0
        ? input.filesExpectedToChange
        : ["runtime/tasks/<taskId>/workspace"],
    securityConsiderations:
      input.securityConsiderations ??
      "Default-DENY policy, single-use nonce approvals, path traversal/reparse rejection, metadata-only audit logging.",
    implementationSteps:
      input.implementationSteps && input.implementationSteps.length > 0
        ? input.implementationSteps
        : [
            "Stage approved inputs into task workspace",
            "Generate candidate implementation in isolated scratch workspace",
            "Request explicit approval for protected file writes or commands",
            "Run deterministic verification checks and capture evidence",
          ],
    acceptanceCriteria:
      input.acceptanceCriteria && input.acceptanceCriteria.length > 0
        ? input.acceptanceCriteria
        : [
            "Blueprint validated against BlueprintSchema",
            "All protected operations explicitly approved and single-use consumed",
            "Verification suite returns exit code 0",
          ],
    testPlan:
      input.testPlan ??
      "Run focused unit/integration checks through VerificationEngineImpl and validate exit code 0.",
    rollbackStrategy:
      input.rollbackStrategy ??
      "Revert unapproved workspace changes; restore protected project files via git checkout if promoted.",
    approvalRequirements: input.approvalRequirements ?? [],
    expectedDeliverables:
      input.expectedDeliverables && input.expectedDeliverables.length > 0
        ? input.expectedDeliverables
        : ["Verified implementation", "Verification evidence", "Final task report"],
    createdAt: now,
    updatedAt: now,
    plannerInvocations: Math.min(1, Math.max(0, input.task.plannerInvocations)),
    reviewerInvocations: 0,
  };

  const contentHash = computeBlueprintHash(base);
  const full = { ...base, contentHash };
  const validation = validateBlueprint(full);
  const blueprint = BlueprintSchema.parse(full);
  return { blueprint, contentHash, validation };
}

export function renderBlueprintMarkdown(blueprint: Blueprint, originalTaskId?: string): string {
  return [
    `# Task Blueprint`,
    ``,
    `- **Task ID:** \`${originalTaskId ?? blueprint.taskId}\``,
    `- **Project ID:** \`${blueprint.projectId}\``,
    `- **Version:** \`${blueprint.blueprintVersion}\``,
    `- **Content Hash:** \`${blueprint.contentHash ?? "unhashed"}\``,
    `- **Created:** ${blueprint.createdAt}`,
    ``,
    `## 1. Objective & Measurable Outcome`,
    `${blueprint.objective}`,
    ``,
    `> ${blueprint.measurableOutcome}`,
    ``,
    `## 2. Scope`,
    `### Included`,
    ...blueprint.scope.map((s) => `- ${s}`),
    ``,
    `### Excluded`,
    ...(blueprint.outOfScope.length ? blueprint.outOfScope.map((s) => `- ${s}`) : ["- None specified"]),
    ``,
    `## 3. Requirements & Technical Assumptions`,
    ...blueprint.requirements.map((r) => `- ${r}`),
    ``,
    ...blueprint.technicalAssumptions.map((a) => `- Assumption: ${a}`),
    ``,
    `## 4. Architecture & Expected Files`,
    `${blueprint.architecture}`,
    ``,
    ...blueprint.filesExpectedToChange.map((f) => `- \`${f}\``),
    ``,
    `## 5. Security Considerations`,
    `${blueprint.securityConsiderations}`,
    ``,
    `## 6. Implementation Steps`,
    ...blueprint.implementationSteps.map((s, i) => `${i + 1}. ${s}`),
    ``,
    `## 7. Acceptance Criteria & Test Plan`,
    ...blueprint.acceptanceCriteria.map((c) => `- [ ] ${c}`),
    ``,
    `${blueprint.testPlan}`,
    ``,
    `## 8. Rollback Strategy`,
    `${blueprint.rollbackStrategy}`,
    ``,
    `## 9. Expected Deliverables`,
    ...blueprint.expectedDeliverables.map((d) => `- ${d}`),
    ``,
  ].join("\n");
}
