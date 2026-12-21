/**
 * Made in Zinjira file write approval broker.
 *
 * Accepts a structured proposal for file.write / file.move operations, never an
 * agent-provided arbitrary destination command. Required claims: task ID, project ID,
 * agent session ID, operation, canonical target, candidate content SHA-256,
 * expected target state, policy version, authenticated approver, expiry, single-use nonce.
 *
 * On promotion, the broker validates path safety (no traversal, ADS, device path,
 * symlinks/junctions/reparse points, or hard-link ambiguity), verifies expected
 * pre-change target state and content hash, atomically consumes the single-use
 * nonce once, and performs an atomic temp-file + rename write.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import type { ApprovalRecord } from "./approval-types.js";
import { ApprovalManager } from "./approval-manager.js";
import {
  PolicyEngine,
  canonicalizePath,
  hasAlternateDataStream,
  hasTraversalSegments,
  isDevicePath,
} from "./policy-engine.js";

export interface FileApprovalBrokerOptions {
  policyEngine: PolicyEngine;
  approvalManager: ApprovalManager;
  policyVersion: string;
}

export interface FileWriteProposal {
  readonly taskId: string;
  readonly projectId: string;
  readonly agentSessionId: string;
  readonly operation: "file.write" | "file.move";
  /** Canonical absolute target path. */
  readonly target: string;
  /** Candidate file content (for writes). */
  readonly candidateContent?: string;
  /** Expected pre-change state: "absent", "exists", or "sha256:<hex>". */
  readonly expectedTargetState?: string;
  readonly purpose: string;
  readonly riskSummary: string;
  readonly ttlMs?: number;
}

export interface FileWriteResult {
  readonly approved: boolean;
  readonly approvalId?: string;
  readonly nonce?: string;
  readonly reason?: string;
  readonly promoted: boolean;
}

export function sha256Hex(content: string | Buffer): string {
  return `sha256:${crypto.createHash("sha256").update(content).digest("hex")}`;
}

/**
 * Inspect every existing path component from root down to `targetPath` using lstatSync
 * to reject any symbolic link / junction / reparse point. Also rejects hard-linked targets.
 */
export function assertNoReparseOrHardLink(targetPath: string): void {
  if (isDevicePath(targetPath)) {
    throw new Error("Device path rejected");
  }
  if (hasAlternateDataStream(targetPath)) {
    throw new Error("Alternate data stream rejected");
  }
  if (hasTraversalSegments(targetPath)) {
    throw new Error("Path traversal segments rejected");
  }

  const resolved = path.resolve(targetPath);
  const parsed = path.parse(resolved);
  const rel = resolved.slice(parsed.root.length);
  const segments = rel.split(path.sep).filter(Boolean);

  let current = parsed.root;
  for (let i = 0; i < segments.length; i++) {
    current = path.join(current, segments[i]);
    if (!fs.existsSync(current)) {
      // Remaining components don't exist yet; stop checking disk entries
      break;
    }
    const st = fs.lstatSync(current);
    if (st.isSymbolicLink()) {
      throw new Error(`Symbolic link / reparse point rejected at ${current}`);
    }
    if (i === segments.length - 1) {
      if (st.isDirectory()) {
        throw new Error(`Target path is a directory: ${current}`);
      }
      if (st.nlink > 1) {
        throw new Error(`Hard-link ambiguity rejected (nlink=${st.nlink}): ${current}`);
      }
    }
  }
}

/** Verify expectedTargetState ("absent", "exists", or "sha256:<hex>") against disk. */
export function verifyExpectedTargetState(targetPath: string, expectedState?: string): void {
  if (!expectedState) return;
  const exists = fs.existsSync(targetPath);
  if (expectedState === "absent") {
    if (exists) {
      throw new Error("Target state mismatch: expected absent, file already exists");
    }
    return;
  }
  if (expectedState === "exists") {
    if (!exists) {
      throw new Error("Target state mismatch: expected existing file, file is absent");
    }
    return;
  }
  if (expectedState.startsWith("sha256:")) {
    if (!exists) {
      throw new Error("Target state mismatch: expected prior hash, file is absent");
    }
    const currentHash = sha256Hex(fs.readFileSync(targetPath));
    if (currentHash !== expectedState) {
      throw new Error(`Target state mismatch: expected ${expectedState}, got ${currentHash}`);
    }
    return;
  }
  throw new Error(`Unsupported expectedTargetState: ${expectedState}`);
}

export class FileApprovalBroker {
  private policyEngine: PolicyEngine;
  private approvalManager: ApprovalManager;
  private policyVersion: string;

  constructor(options: FileApprovalBrokerOptions) {
    this.policyEngine = options.policyEngine;
    this.approvalManager = options.approvalManager;
    this.policyVersion = options.policyVersion;
  }

  /**
   * Request approval for a file write. Validates the target against policy and
   * filesystem reparse/link invariants first.
   */
  async requestFileWriteApproval(
    proposal: FileWriteProposal,
    userId: string,
    sessionId: string,
  ): Promise<FileWriteResult> {
    if (proposal.operation === "file.move") {
      return {
        approved: false,
        reason: "file.move is disabled until separately authorized",
        promoted: false,
      };
    }

    const policy = this.policyEngine.evaluate(
      "file.write",
      proposal.target,
      "opencode",
      proposal.projectId,
    );
    if (policy.decision === "DENY") {
      return { approved: false, reason: policy.reason, promoted: false };
    }

    let canonicalTarget: string;
    try {
      canonicalTarget = canonicalizePath(proposal.target);
      assertNoReparseOrHardLink(canonicalTarget);
    } catch (err) {
      return {
        approved: false,
        reason: err instanceof Error ? err.message : String(err),
        promoted: false,
      };
    }

    let contentSha256: string | undefined;
    if (proposal.candidateContent !== undefined) {
      contentSha256 = sha256Hex(proposal.candidateContent);
    }

    const record = await this.approvalManager.createApproval({
      userId,
      sessionId,
      taskId: proposal.taskId,
      projectId: proposal.projectId,
      agentSessionId: proposal.agentSessionId,
      policyVersion: this.policyVersion,
      operation: proposal.operation,
      target: canonicalTarget,
      arguments: [],
      workingDirectory: path.dirname(canonicalTarget),
      contentSha256,
      expectedTargetState: proposal.expectedTargetState,
      purpose: proposal.purpose,
      riskSummary: proposal.riskSummary,
      ttlMs: proposal.ttlMs,
    });

    return { approved: true, approvalId: record.id, nonce: record.nonce, promoted: false };
  }

  /**
   * Promote (atomically write) the approved file. Revalidates policy, symlink/reparse
   * safety, expected target state, and content hash, then atomically consumes the
   * single-use nonce ONCE before writing.
   */
  async promoteFileWrite(
    approvalId: string,
    nonce: string,
    candidateContent: string,
    bindingOverride?: Partial<{
      taskId: string;
      projectId: string;
      agentSessionId: string;
      target: string;
      expectedTargetState: string;
    }>,
  ): Promise<{ ok: true; record: ApprovalRecord; bytesWritten: number } | { ok: false; reason: string }> {
    const existing = this.approvalManager.getApproval(approvalId);
    if (!existing) {
      return { ok: false, reason: `Approval ${approvalId} not found` };
    }
    if (existing.operation !== "file.write") {
      return { ok: false, reason: `Invalid operation for file promotion: ${existing.operation}` };
    }

    const actualHash = sha256Hex(candidateContent);
    const targetToCheck = bindingOverride?.target ?? existing.target;

    // 1. Policy re-check before consumption or write.
    const policy = this.policyEngine.evaluate(
      "file.write",
      targetToCheck,
      "opencode",
      bindingOverride?.projectId ?? existing.projectId,
    );
    if (policy.decision === "DENY") {
      return { ok: false, reason: `Policy denied at promotion: ${policy.reason}` };
    }

    // 2. Filesystem reparse-point / hard-link / target-state check before consumption.
    try {
      assertNoReparseOrHardLink(targetToCheck);
      verifyExpectedTargetState(targetToCheck, existing.expectedTargetState);
    } catch (err) {
      return { ok: false, reason: err instanceof Error ? err.message : String(err) };
    }

    // 3. Atomically consume single-use approval once with full binding.
    const consumed = await this.approvalManager.consumeApproval(approvalId, nonce, {
      taskId: bindingOverride?.taskId ?? existing.taskId,
      projectId: bindingOverride?.projectId ?? existing.projectId,
      agentSessionId: bindingOverride?.agentSessionId ?? existing.agentSessionId,
      operation: "file.write",
      target: targetToCheck,
      contentSha256: actualHash,
      expectedTargetState: bindingOverride?.expectedTargetState ?? existing.expectedTargetState,
      policyVersion: this.policyVersion,
    });
    if (!consumed.ok) {
      return consumed;
    }

    // 4. Atomic temp-file write + rename inside the target parent directory.
    const bytes = await writeFileAtomic(consumed.record.target, candidateContent);
    return { ok: true, record: consumed.record, bytesWritten: bytes };
  }
}

async function writeFileAtomic(target: string, content: string): Promise<number> {
  const dir = path.dirname(target);
  await fsp.mkdir(dir, { recursive: true });
  assertNoReparseOrHardLink(target);
  const tmpName = `.made-in-zinjira-tmp-${process.pid}-${crypto.randomBytes(8).toString("hex")}`;
  const tmpPath = path.join(dir, tmpName);
  const buf = Buffer.from(content, "utf8");
  await fsp.writeFile(tmpPath, buf);
  await fsp.rename(tmpPath, target);
  return buf.byteLength;
}
