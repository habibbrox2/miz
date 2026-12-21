import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { TaskOrchestrationStore } from "../../../src/core/task-orchestration-store.js";

const directories: string[] = [];

function runClaimWorker(statePath: string, sessionId: string): Promise<unknown> {
  const script = `
    import { TaskOrchestrationStore } from "./src/core/task-orchestration-store.ts";
    const store = new TaskOrchestrationStore({ statePath: process.env.MADE_IN_ZINJIRA_TEST_STATE });
    const claim = await store.claimNext({
      projectId: "project-a",
      ownerSessionId: process.env.MADE_IN_ZINJIRA_TEST_SESSION,
      ownerPid: process.pid,
    });
    process.stdout.write(JSON.stringify(claim ? {
      taskId: claim.entry.taskId,
      ownerSessionId: claim.lock.ownerSessionId,
      token: claim.lock.token,
    } : null));
  `;

  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", "-e", script], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        MADE_IN_ZINJIRA_TEST_STATE: statePath,
        MADE_IN_ZINJIRA_TEST_SESSION: sessionId,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => { stdout += chunk; });
    child.stderr.on("data", (chunk: string) => { stderr += chunk; });
    child.once("error", reject);
    child.once("close", (code) => {
      if (code !== 0) {
        reject(new Error(`Claim worker exited ${code}: ${stderr}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch {
        reject(new Error(`Claim worker returned invalid JSON: ${stdout}; stderr: ${stderr}`));
      }
    });
  });
}

afterEach(() => {
  for (const directory of directories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

describe("Task orchestration cross-process contention", () => {
  it("allows exactly one of two independent Node processes to claim a project task", async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "made-in-zinjira-cross-process-"));
    directories.push(directory);
    const statePath = path.join(directory, "orchestration.json");
    const store = new TaskOrchestrationStore({ statePath });
    await store.enqueue({
      taskId: "task-1",
      projectId: "project-a",
      title: "Single-writer test",
      description: "Two independent processes must not claim this simultaneously",
    });

    const claims = await Promise.all([
      runClaimWorker(statePath, "worker-a"),
      runClaimWorker(statePath, "worker-b"),
    ]);
    const successful = claims.filter(Boolean) as Array<{
      taskId: string;
      ownerSessionId: string;
      token: string;
    }>;

    expect(successful).toHaveLength(1);
    expect(successful[0].taskId).toBe("task-1");
    expect(["worker-a", "worker-b"]).toContain(successful[0].ownerSessionId);
    expect((await store.listQueue({ status: "active" })).map((entry) => entry.taskId)).toEqual(["task-1"]);
  });

  it("keeps an expired project lease while the owning process is still alive, then reclaims after exit", async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "made-in-zinjira-live-owner-"));
    directories.push(directory);
    const statePath = path.join(directory, "orchestration.json");
    const store = new TaskOrchestrationStore({ statePath });
    await store.enqueue({
      taskId: "task-1",
      projectId: "project-a",
      title: "Live owner lease",
      description: "Must not be stolen while the process remains alive",
    });
    await store.enqueue({
      taskId: "task-2",
      projectId: "project-a",
      title: "Next FIFO task",
      description: "Can be claimed after the previous owner exits",
    });

    const script = [
      'import { TaskOrchestrationStore } from "./src/core/task-orchestration-store.ts";',
      'const store = new TaskOrchestrationStore({ statePath: process.env.MADE_IN_ZINJIRA_TEST_STATE });',
      'const claim = await store.claimNext({ projectId: "project-a", ownerSessionId: "live-owner", ownerPid: process.pid, leaseMs: 5_000 });',
      'process.stdout.write(JSON.stringify({ pid: process.pid, taskId: claim?.entry.taskId, token: claim?.lock.token }) + "\\n");',
      'setInterval(() => {}, 1_000);',
    ].join("\n");

    const child = spawn(process.execPath, ["--import", "tsx", "-e", script], {
      cwd: process.cwd(),
      env: { ...process.env, MADE_IN_ZINJIRA_TEST_STATE: statePath },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");

    const ownerReady = new Promise<{ pid: number; taskId: string; token: string }>((resolve, reject) => {
      child.stdout.on("data", (chunk: string) => {
        stdout += chunk;
        const line = stdout.split(/\r?\n/).find((item) => item.trim());
        if (!line) return;
        try {
          resolve(JSON.parse(line));
        } catch {
          reject(new Error("Invalid live-owner payload: " + line + "; stderr: " + stderr));
        }
      });
      child.stderr.on("data", (chunk: string) => { stderr += chunk; });
      child.once("error", reject);
      child.once("close", (code) => {
        if (!stdout.trim()) reject(new Error("Live owner exited before claiming (code " + code + "): " + stderr));
      });
    });

    try {
      const owner = await ownerReady;
      expect(owner.pid).toBe(child.pid);
      expect(owner.taskId).toBe("task-1");

      await new Promise((resolve) => setTimeout(resolve, 5_500));
      await expect(store.claimNext({
        projectId: "project-a",
        ownerSessionId: "second-session",
        ownerPid: process.pid,
      })).resolves.toBeUndefined();

      expect((await store.getLockStatus("project-a"))?.ownerPid).toBe(owner.pid);
      expect((await store.getQueueEntry("task-1"))?.status).toBe("active");
      expect((await store.getQueueEntry("task-2"))?.status).toBe("queued");

      const exited = new Promise<void>((resolve) => child.once("close", () => resolve()));
      child.kill();
      await exited;

      const replacement = await store.claimNext({
        projectId: "project-a",
        ownerSessionId: "recovery-session",
        ownerPid: process.pid,
      });
      expect(replacement?.entry.taskId).toBe("task-2");
      expect(replacement?.lock.token).not.toBe(owner.token);
      await expect(store.heartbeat({
        projectId: "project-a",
        taskId: "task-1",
        ownerSessionId: "live-owner",
        lockToken: owner.token,
      })).rejects.toMatchObject({ code: "LOCK_OWNERSHIP_MISMATCH" });
      expect((await store.getQueueEntry("task-1"))?.status).toBe("paused");
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        const exited = new Promise<void>((resolve) => child.once("close", () => resolve()));
        child.kill();
        await exited;
      }
    }
  }, 15_000);
});
