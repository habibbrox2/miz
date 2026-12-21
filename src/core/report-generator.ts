/**
 * Made in Zinjira final task report generator.
 *
 * Generates the final implementation report required by
 * docs/specifications/complete-mvp-implementation-master-instruction.md §10 (§565-579).
 */

import type { TaskImport, AgentSessionImport } from "../core/persistence.js";
import type { ApprovalRecord } from "../security/approval-types.js";
import type { VerificationResult } from "../verification/types.js";

export interface FinalReportInput {
  readonly task: TaskImport;
  readonly blueprintHash?: string;
  readonly sessions: ReadonlyArray<AgentSessionImport>;
  readonly modifiedFiles: ReadonlyArray<string>;
  readonly approvals: ReadonlyArray<ApprovalRecord>;
  readonly verification?: VerificationResult;
  readonly securityFindings: ReadonlyArray<string>;
  readonly knownLimitations: ReadonlyArray<string>;
  readonly remainingRisks: ReadonlyArray<string>;
}

export function generateFinalReport(input: FinalReportInput): string {
  const { task } = input;
  const lines: string[] = [
    `# Made in Zinjira Final Implementation Report`,
    ``,
    `## 1. Task Summary`,
    `- **Task ID:** \`${task.id}\``,
    `- **Project ID:** \`${task.projectId}\``,
    `- **Title:** ${task.title}`,
    `- **Classification:** ${task.classification}`,
    `- **Final Status:** **${task.status}**`,
    `- **Created:** ${task.createdAt}`,
    `- **Updated:** ${task.updatedAt}`,
    ``,
    `## 2. Blueprint Reference`,
    `- **Blueprint Hash:** \`${input.blueprintHash ?? task.blueprintHash ?? "none"}\``,
    `- **Planner Invocations:** ${task.plannerInvocations} (policy max: 1)`,
    `- **Reviewer Invocations:** ${task.reviewerInvocations ?? 0}`,
    ``,
    `## 3. Agent Execution Summary`,
    ...(input.sessions.length === 0
      ? [`- No external agent sessions recorded.`]
      : input.sessions.map(
          (s) =>
            `- **${s.agent}** (\`${s.id}\`): exe=\`${s.executablePath}\`, exitCode=${s.exitCode ?? "n/a"}, terminated=${s.terminated}`,
        )),
    ``,
    `## 4. Modified / Candidate Files`,
    ...(input.modifiedFiles.length === 0
      ? [`- No files modified.`]
      : input.modifiedFiles.map((f) => `- \`${f}\``)),
    ``,
    `## 5. Approval History`,
    ...(input.approvals.length === 0
      ? [`- No approval records.`]
      : input.approvals.map(
          (a) =>
            `- \`${a.id}\` | op=\`${a.operation}\` | target=\`${a.target}\` | decision=**${a.decision}** | decidedBy=${a.decidedBy ?? "-"}`,
        )),
    ``,
    `## 6. Test & Verification Results`,
    ...(input.verification
      ? [
          `- **Overall Status:** **${input.verification.overallStatus}** (${input.verification.durationMs}ms)`,
          ...input.verification.checks.map(
            (c) =>
              `- \`${c.checkId}\` (${c.name}): **${c.status}** (exit=${c.exitCode ?? "null"}, ${c.durationMs}ms) — ${c.evidence}`,
          ),
        ]
      : [`- Verification not executed.`]),
    ``,
    `## 7. Security Findings`,
    ...(input.securityFindings.length === 0
      ? [`- No material security findings observed within tested scope.`]
      : input.securityFindings.map((f) => `- ${f}`)),
    ``,
    `## 8. Known Limitations`,
    ...(input.knownLimitations.length === 0
      ? [`- Standard Windows host limitations documented in docs/known-limitations.md.`]
      : input.knownLimitations.map((l) => `- ${l}`)),
    ``,
    `## 9. Remaining Risks`,
    ...(input.remainingRisks.length === 0
      ? [`- None beyond documented host boundaries.`]
      : input.remainingRisks.map((r) => `- ${r}`)),
    ``,
  ];

  return lines.join("\n");
}
