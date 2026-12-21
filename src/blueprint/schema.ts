/**
 * Made in Zinjira blueprint schema.
 *
 * Machine-readable validation schema for task blueprints per
 * docs/specifications/complete-mvp-implementation-master-instruction.md §6.C (§226-242)
 * and docs/specifications/blueprint-format.md.
 *
 * A blueprint is the single reusable implementation contract produced before coding
 * when planning is warranted. It is not a code patch. It is immutable after approval.
 */

import { z } from "zod";

export const BlueprintSchema = z.object({
  // Identity
  taskId: z.string().uuid("taskId must be a UUID"),
  projectId: z.string().uuid("projectId must be a UUID"),
  blueprintVersion: z.string().min(1, "blueprintVersion is required"),
  contentHash: z.string().optional(), // SHA-256 of the approved blueprint content

  // Objective and scope
  objective: z.string().min(1, "objective is required"),
  measurableOutcome: z.string().min(1, "measurableOutcome is required"),
  scope: z.array(z.string()).min(1, "scope must include at least one item"),
  outOfScope: z.array(z.string()).default([]),

  // Requirements and assumptions
  requirements: z.array(z.string()).min(1, "requirements must include at least one item"),
  technicalAssumptions: z.array(z.string()).default([]),

  // Architecture
  architecture: z.string().min(1, "architecture is required"),
  filesExpectedToChange: z
    .array(z.string())
    .min(1, "filesExpectedToChange must include at least one item"),

  // Security
  securityConsiderations: z.string().min(1, "securityConsiderations is required"),

  // Implementation
  implementationSteps: z
    .array(z.string())
    .min(1, "implementationSteps must include at least one item"),
  acceptanceCriteria: z
    .array(z.string())
    .min(1, "acceptanceCriteria must include at least one item"),
  testPlan: z.string().min(1, "testPlan is required"),
  rollbackStrategy: z.string().min(1, "rollbackStrategy is required"),

  // Approval requirements
  approvalRequirements: z
    .array(
      z.object({
        operation: z.enum(["file.write", "terminal.execute"]),
        target: z.string(),
        reason: z.string(),
      }),
    )
    .default([]),

  // Deliverables and metadata
  expectedDeliverables: z.array(z.string()).default([]),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  plannerInvocations: z.number().int().min(0).max(1).default(0),
  reviewerInvocations: z.number().int().min(0).default(0),
});

export type Blueprint = z.infer<typeof BlueprintSchema>;

/** Minimal task-metadata fields required by blueprint-format.md §46-55. */
export const TaskMetadataSchema = z.object({
  taskId: z.string().uuid(),
  projectId: z.string().uuid(),
  taskTitle: z.string().min(1),
  classification: z.enum(["small", "medium", "complex", "critical"]),
  status: z.string().min(1),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  approvedProjectRoot: z.string().min(1),
  baseGitCommit: z.string().optional(),
  plannerInvocationCount: z.number().int().min(0).max(1).default(0),
  reviewerInvocationCount: z.number().int().min(0).default(0),
  agentVersions: z
    .array(
      z.object({
        agent: z.enum(["opencode", "codex", "claude"]),
        executablePath: z.string(),
        version: z.string().optional(),
      }),
    )
    .default([]),
  blueprintVersion: z.string().optional(),
  blueprintContentHash: z.string().optional(),
  acceptanceCriteria: z.array(z.string()).default([]),
  verificationStatus: z.string().optional(),
});

export type TaskMetadata = z.infer<typeof TaskMetadataSchema>;
