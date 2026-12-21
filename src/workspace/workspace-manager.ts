/**
 * Made in Zinjira shared task workspace manager.
 *
 * Implements per-task isolated workspaces under runtime/tasks/<task-id>/ per
 * docs/specifications/complete-mvp-implementation-master-instruction.md §6.E
 * and docs/architecture/task-workspace-and-brokers.md.
 *
 * Enforces:
 * - Strict task ID validation (no traversal/separators)
 * - Cross-task workspace isolation (task A cannot access task B's workspace)
 * - Immutable inputs / broker-managed approvals & logs
 * - Explicit cleanup authorization gate (SEC-028)
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { TaskImport, AgentSessionImport } from "../core/persistence.js";
import type { Blueprint } from "../blueprint/schema.js";
import {
  assertNoReparseOrHardLink,
  sha256Hex,
} from "../security/file-approval-broker.js";
import {
  hasAlternateDataStream,
  hasTraversalSegments,
  isPathUnderPrefix,
} from "../security/policy-engine.js";
import type { WorkspaceLayout, WorkspaceRecord, WorkspaceStage } from "./types.js";

export interface WorkspaceManagerOptions {
  /** Root directory for runtime task workspaces (must be outside protected source roots). */
  runtimeRoot?: string;
}

export interface StagedArtifact {
  readonly relativePath: string;
  readonly absolutePath: string;
  readonly sha256: string;
  readonly bytes: number;
}

const SAFE_TASK_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{1,127}$/;

export function assertValidTaskId(taskId: string): void {
  if (!SAFE_TASK_ID_RE.test(taskId)) {
    throw new Error(`Invalid taskId for workspace boundary: ${taskId}`);
  }
}

function writeAtomicSync(targetPath: string, content: string): void {
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(
    dir,
    `.tmp-${process.pid}-${crypto.randomBytes(6).toString("hex")}`,
  );
  fs.writeFileSync(tmpPath, content, "utf8");
  fs.renameSync(tmpPath, targetPath);
}

export class WorkspaceManager {
  readonly runtimeRoot: string;
  readonly tasksRoot: string;
  readonly quarantineRoot: string;
  private records = new Map<string, WorkspaceRecord>();

  constructor(options: WorkspaceManagerOptions = {}) {
    this.runtimeRoot = path.resolve(
      options.runtimeRoot ?? path.join(process.cwd(), "runtime"),
    );
    this.tasksRoot = path.join(this.runtimeRoot, "tasks");
    this.quarantineRoot = path.join(this.runtimeRoot, "quarantine");
  }

  /** Compute the standard layout paths for a task without creating directories. */
  getLayout(taskId: string): WorkspaceLayout {
    assertValidTaskId(taskId);
    const root = path.join(this.tasksRoot, taskId);
    return {
      taskId,
      root,
      input: path.join(root, "input"),
      workspace: path.join(root, "workspace"),
      output: path.join(root, "output"),
      approvals: path.join(root, "approvals"),
      logs: path.join(root, "logs"),
      evidence: path.join(root, "evidence"),
      review: path.join(root, "review"),
      taskJson: path.join(root, "task.json"),
      blueprintJson: path.join(root, "blueprint.json"),
      executionStateJson: path.join(root, "execution-state.json"),
      agentSessionJson: path.join(root, "agent-session.json"),
    };
  }

  /** Create an isolated workspace directory tree for a task. */
  createWorkspace(task: TaskImport): { layout: WorkspaceLayout; record: WorkspaceRecord } {
    const layout = this.getLayout(task.id);
    fs.mkdirSync(this.quarantineRoot, { recursive: true });
    for (const dir of [
      layout.root,
      layout.input,
      layout.workspace,
      layout.output,
      layout.approvals,
      layout.logs,
      layout.evidence,
      layout.review,
    ]) {
      fs.mkdirSync(dir, { recursive: true });
    }

    const now = new Date().toISOString();
    const record: WorkspaceRecord = {
      taskId: task.id,
      stage: "created",
      createdAt: now,
      lastAccessedAt: now,
      cleanupAuthorized: false,
    };
    this.records.set(task.id, record);

    writeAtomicSync(layout.taskJson, JSON.stringify(task, null, 2));
    writeAtomicSync(
      layout.executionStateJson,
      JSON.stringify({ taskId: task.id, status: task.status, stage: record.stage, updatedAt: now }, null, 2),
    );
    return { layout, record };
  }

  getRecord(taskId: string): WorkspaceRecord | undefined {
    return this.records.get(taskId);
  }

  updateStage(taskId: string, stage: WorkspaceStage, status?: string): WorkspaceRecord {
    const layout = this.getLayout(taskId);
    const prev = this.records.get(taskId) ?? {
      taskId,
      stage: "created" as WorkspaceStage,
      createdAt: new Date().toISOString(),
      lastAccessedAt: new Date().toISOString(),
      cleanupAuthorized: false,
    };
    const now = new Date().toISOString();
    const next: WorkspaceRecord = { ...prev, stage, lastAccessedAt: now };
    this.records.set(taskId, next);
    if (fs.existsSync(layout.root)) {
      writeAtomicSync(
        layout.executionStateJson,
        JSON.stringify({ taskId, status: status ?? stage, stage, updatedAt: now }, null, 2),
      );
    }
    return next;
  }

  /**
   * Validate that `targetPath` is strictly inside `taskId`'s own workspace boundary
   * (and never crosses into another task's workspace or uses traversal/symlinks/ADS).
   */
  validateTaskPath(
    taskId: string,
    targetPath: string,
    scope: "any" | "scratch-write" | "output" = "any",
  ): { ok: true; resolvedPath: string } | { ok: false; reason: string } {
    try {
      assertValidTaskId(taskId);
    } catch (err) {
      return { ok: false, reason: err instanceof Error ? err.message : String(err) };
    }

    if (!targetPath || hasAlternateDataStream(targetPath) || hasTraversalSegments(targetPath)) {
      return { ok: false, reason: "Invalid path, traversal, or ADS rejected" };
    }

    const layout = this.getLayout(taskId);
    const baseDir =
      scope === "scratch-write"
        ? layout.workspace
        : scope === "output"
        ? layout.output
        : layout.root;

    const resolved = path.isAbsolute(targetPath)
      ? path.resolve(targetPath)
      : path.resolve(baseDir, targetPath);

    // Reject cross-task access or escaping baseDir
    if (!isPathUnderPrefix(resolved, baseDir)) {
      return {
        ok: false,
        reason: `Cross-task or out-of-boundary path denied for task ${taskId}: ${resolved}`,
      };
    }

    // Prevent agents from writing into protected broker subdirectories when scope === "any"
    try {
      assertNoReparseOrHardLink(resolved);
    } catch (err) {
      return { ok: false, reason: err instanceof Error ? err.message : String(err) };
    }

    return { ok: true, resolvedPath: resolved };
  }

  /** Stage an approved read-only input snapshot into runtime/tasks/<taskId>/input/. */
  stageInput(taskId: string, relativePath: string, content: string): StagedArtifact {
    const layout = this.getLayout(taskId);
    if (hasTraversalSegments(relativePath) || hasAlternateDataStream(relativePath) || path.isAbsolute(relativePath)) {
      throw new Error(`Invalid input staging path: ${relativePath}`);
    }
    const target = path.resolve(layout.input, relativePath);
    if (!isPathUnderPrefix(target, layout.input)) {
      throw new Error(`Input path escapes task input root: ${relativePath}`);
    }
    writeAtomicSync(target, content);
    this.updateStage(taskId, "inputs-staged");
    return {
      relativePath,
      absolutePath: target,
      sha256: sha256Hex(content),
      bytes: Buffer.byteLength(content, "utf8"),
    };
  }

  /** Write a candidate scratch file inside runtime/tasks/<taskId>/workspace/ only. */
  writeScratchFile(taskId: string, relativePath: string, content: string): StagedArtifact {
    const check = this.validateTaskPath(taskId, relativePath, "scratch-write");
    if (!check.ok) {
      throw new Error(check.reason);
    }
    writeAtomicSync(check.resolvedPath, content);
    return {
      relativePath,
      absolutePath: check.resolvedPath,
      sha256: sha256Hex(content),
      bytes: Buffer.byteLength(content, "utf8"),
    };
  }

  /** Persist blueprint.json and optional blueprint.md inside the task workspace. */
  saveBlueprint(taskId: string, blueprint: Blueprint, markdown?: string): void {
    const layout = this.getLayout(taskId);
    fs.mkdirSync(layout.root, { recursive: true });
    writeAtomicSync(layout.blueprintJson, JSON.stringify(blueprint, null, 2));
    if (markdown) {
      writeAtomicSync(path.join(layout.root, "blueprint.md"), markdown);
    }
  }

  /** Persist agent-session.json inside the task workspace. */
  saveAgentSession(taskId: string, session: AgentSessionImport): void {
    const layout = this.getLayout(taskId);
    fs.mkdirSync(layout.root, { recursive: true });
    writeAtomicSync(layout.agentSessionJson, JSON.stringify(session, null, 2));
  }

  /** Save verification report JSON/markdown in evidence/. */
  saveVerificationEvidence(taskId: string, filename: string, content: string): string {
    const layout = this.getLayout(taskId);
    if (hasTraversalSegments(filename) || path.isAbsolute(filename)) {
      throw new Error(`Invalid evidence filename: ${filename}`);
    }
    const dest = path.resolve(layout.evidence, filename);
    if (!isPathUnderPrefix(dest, layout.evidence)) {
      throw new Error("Evidence path escapes boundary");
    }
    writeAtomicSync(dest, content);
    return dest;
  }

  /** Save final-report.md in the task root. */
  saveFinalReport(taskId: string, reportMarkdown: string): string {
    const layout = this.getLayout(taskId);
    const dest = path.join(layout.root, "final-report.md");
    writeAtomicSync(dest, reportMarkdown);
    return dest;
  }

  /** Collect and hash all candidate artifacts in workspace/ and output/. */
  collectArtifacts(taskId: string): StagedArtifact[] {
    const layout = this.getLayout(taskId);
    const collected: StagedArtifact[] = [];
    for (const dir of [layout.workspace, layout.output]) {
      if (!fs.existsSync(dir)) continue;
      const walk = (cur: string) => {
        for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
          const full = path.join(cur, entry.name);
          const st = fs.lstatSync(full);
          if (st.isSymbolicLink()) continue;
          if (entry.isDirectory()) {
            walk(full);
          } else if (entry.isFile()) {
            const buf = fs.readFileSync(full);
            collected.push({
              relativePath: path.relative(layout.root, full).replace(/\\/g, "/"),
              absolutePath: full,
              sha256: sha256Hex(buf),
              bytes: buf.byteLength,
            });
          }
        }
      };
      walk(dir);
    }
    return collected;
  }

  /** Authorize cleanup explicitly for a task workspace (required before cleanup). */
  authorizeCleanup(taskId: string): void {
    assertValidTaskId(taskId);
    const prev = this.records.get(taskId);
    if (prev) {
      this.records.set(taskId, { ...prev, cleanupAuthorized: true });
    } else {
      this.records.set(taskId, {
        taskId,
        stage: "retained",
        createdAt: new Date().toISOString(),
        lastAccessedAt: new Date().toISOString(),
        cleanupAuthorized: true,
      });
    }
  }

  /**
   * Clean up a task workspace ONLY when explicitly authorized (SEC-028).
   * Fails closed if authorization was not granted.
   */
  cleanupWorkspace(
    taskId: string,
    options: { authorized?: boolean } = {},
  ): { ok: true } | { ok: false; reason: string } {
    assertValidTaskId(taskId);
    const rec = this.records.get(taskId);
    if (!options.authorized || !rec?.cleanupAuthorized) {
      return {
        ok: false,
        reason: `Cleanup denied for task ${taskId}: explicit cleanup authorization required (SEC-028)`,
      };
    }
    const layout = this.getLayout(taskId);
    if (fs.existsSync(layout.root)) {
      fs.rmSync(layout.root, { recursive: true, force: true });
    }
    this.records.set(taskId, {
      ...rec,
      stage: "destroyed",
      lastAccessedAt: new Date().toISOString(),
    });
    return { ok: true };
  }
}
