/**
 * Made in Zinjira verification engine types.
 *
 * Per docs/specifications/complete-mvp-implementation-master-instruction.md §6.H:
 * automated checks appropriate to the target project — unit tests, integration tests,
 * type checking, linting, build verification, dependency checks, security checks,
 * artifact validation. Never report a test as passed unless it actually ran and
 * returned a successful result.
 */

export type VerificationStatus = "passed" | "failed" | "skipped" | "error";

export interface CheckResult {
  readonly checkId: string;
  readonly name: string;
  readonly status: VerificationStatus;
  readonly command: string;
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly durationMs: number;
  readonly evidence: string; // sanitized summary, never secrets
  readonly ranAt: string;
}

export interface VerificationResult {
  readonly taskId: string;
  readonly overallStatus: VerificationStatus;
  readonly checks: CheckResult[];
  readonly startedAt: string;
  readonly completedAt: string;
  readonly durationMs: number;
}

export interface CheckInput {
  readonly checkId: string;
  readonly name: string;
  readonly command: string;
  readonly args: ReadonlyArray<string>;
  readonly cwd: string;
  readonly timeoutMs: number;
  readonly environment?: ReadonlyArray<[string, string]>;
}

export interface VerificationEngine {
  runCheck(input: CheckInput): Promise<CheckResult>;
  runSuite(inputs: CheckInput[], taskId: string): Promise<VerificationResult>;
}
