/**
 * Unit tests for the Made in Zinjira persistence layer (sql.js SQLite).
 *
 * Covers project/task/session/approval CRUD, export/load, and blueprint storage.
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { SqlPersistence, type ApprovalImport } from "../../../src/core/persistence.js";

function makeProject(overrides: Partial<Parameters<SqlPersistence["createProject"]>[0]> = {}) {
  const now = new Date().toISOString();
  return {
    id: "proj_1",
    rootPath: "F:\\Development\\Tools\\SpecWeft",
    name: "SpecWeft",
    description: undefined,
    createdAt: new Date(now),
    updatedAt: new Date(now),
    ...overrides,
  };
}

function makeApproval(overrides: Partial<Parameters<SqlPersistence["createApproval"]>[0]> = {}) {
  const now = new Date().toISOString();
  const expiry = new Date(Date.now() + 3_600_000).toISOString();
  return {
    id: "appr_1",
    nonce: "nonce_abc123",
    userId: "user_1",
    sessionId: "sess_1",
    taskId: "task_1",
    projectId: "proj_1",
    agentSessionId: "asess_1",
    policyVersion: "1.0",
    operation: "file.write",
    target: "F:/Development/Tools/SpecWeft/src/foo.ts",
    arguments: [],
    workingDirectory: "F:/Development/Tools/SpecWeft",
    contentSha256: "sha256:abc",
    expectedTargetState: undefined,
    purpose: "Write foo.ts",
    riskSummary: "low",
    createdAt: now,
    expiresAt: expiry,
    maxUses: 1,
    decision: "pending",
    ...overrides,
  } as ApprovalImport;
}

describe("persistence", () => {
  let db: SqlPersistence;

  beforeEach(async () => {
    db = new SqlPersistence();
    await db.init();
  });

  afterEach(() => {
    db.close();
  });

  it("creates and retrieves a project", () => {
    const project = makeProject();
    db.createProject(project);
    const got = db.getProject("proj_1");
    expect(got).toBeDefined();
    expect(got?.id).toBe("proj_1");
    expect(got?.name).toBe("SpecWeft");
    expect(got?.rootPath).toBe("F:\\Development\\Tools\\SpecWeft");
  });

  it("returns undefined for unknown project", () => {
    expect(db.getProject("nope")).toBeUndefined();
  });

  it("creates and retrieves a task", async () => {
    db.createProject(makeProject());
    const now = new Date().toISOString();
    const task = {
      id: "task_1",
      projectId: "proj_1",
      title: "T",
      description: "D",
      classification: "small" as const,
      status: "CREATED" as const,
      priority: "normal" as const,
      createdAt: now,
      updatedAt: now,
      plannerInvocations: 0,
    };
    db.createTask(task);
    const got = db.getTask("task_1");
    expect(got).toBeDefined();
    expect(got?.status).toBe("CREATED");
  });

  it("persists native agent session IDs for CLI resume after restart", () => {
    db.createProject(makeProject());
    const now = new Date().toISOString();
    db.createTask({
      id: "task_session",
      projectId: "proj_1",
      title: "Resume task",
      description: "Persist CLI native session identifiers",
      classification: "medium",
      status: "IMPLEMENTING",
      priority: "normal",
      createdAt: now,
      updatedAt: now,
      plannerInvocations: 0,
    });
    db.createAgentSession({
      id: "agent_session_1",
      taskId: "task_session",
      agent: "codex",
      executablePath: "codex",
      nativeSessionId: "thread-native-123",
      version: "0.174.0",
      cwd: "F:/Development/Tools/SpecWeft",
      startedAt: now,
      exitedAt: now,
      exitCode: 0,
      terminated: false,
    });

    expect(db.getAgentSessionsForTask("task_session")[0]).toMatchObject({
      id: "agent_session_1",
      nativeSessionId: "thread-native-123",
      agent: "codex",
    });

    db.updateAgentSession({ id: "agent_session_1", nativeSessionId: "thread-native-456" });
    expect(db.getAgentSessionsForTask("task_session")[0].nativeSessionId).toBe("thread-native-456");
  });

  it("lists tasks and filters by status", async () => {
    db.createProject(makeProject());
    const now = new Date().toISOString();
    db.createTask({
      id: "t1",
      projectId: "proj_1",
      title: "T1",
      description: "D",
      classification: "small",
      status: "CREATED",
      priority: "normal",
      createdAt: now,
      updatedAt: now,
      plannerInvocations: 0,
    });
    db.createTask({
      id: "t2",
      projectId: "proj_1",
      title: "T2",
      description: "D",
      classification: "small",
      status: "ANALYZING",
      priority: "normal",
      createdAt: now,
      updatedAt: now,
      plannerInvocations: 0,
    });

    const created = db.listTasks({ status: "CREATED" });
    expect(created.length).toBe(1);
    const analysing = db.listTasks({ status: "ANALYZING" });
    expect(analysing.length).toBe(1);
  });

  it("updates a task", () => {
    db.createProject(makeProject());
    db.createTask({
      id: "t1",
      projectId: "proj_1",
      title: "T",
      description: "D",
      classification: "small",
      status: "CREATED",
      priority: "normal",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      plannerInvocations: 0,
    });
    db.updateTask({ id: "t1", status: "ANALYZING", updatedAt: new Date().toISOString() });
    const got = db.getTask("t1");
    expect(got?.status).toBe("ANALYZING");
  });

  it("creates and retrieves an approval", () => {
    const approval = makeApproval();
    db.createApproval(approval);
    const got = db.getApproval("appr_1");
    expect(got).toBeDefined();
    expect(got?.nonce).toBe("nonce_abc123");
    expect(got?.operation).toBe("file.write");
    expect(got?.decision).toBe("pending");
  });

  it("updates an approval decision", () => {
    const approval = makeApproval();
    db.createApproval(approval);
    db.updateApproval({
      id: "appr_1",
      decision: "approved",
      decidedAt: new Date().toISOString(),
      decidedBy: "user_1",
    });
    const got = db.getApproval("appr_1");
    expect(got?.decision).toBe("approved");
    expect(got?.decidedBy).toBe("user_1");
  });

  it("lists approvals for a task", () => {
    db.createApproval(makeApproval());
    db.createApproval(makeApproval({ id: "appr_2", nonce: "nonce_2" }));
    const forTask = db.getApprovalsForTask("task_1");
    expect(forTask.length).toBe(2);
  });

  it("exports and loads the database", () => {
    db.createProject(makeProject());
    const exported = db.export();
    expect(exported.length).toBeGreaterThan(0);

    const db2 = new SqlPersistence();
    db2.load(exported);
    const got = db2.getProject("proj_1");
    expect(got?.name).toBe("SpecWeft");
    db2.close();
  });

  it("saves and retrieves a blueprint", () => {
    const blueprint = {
      taskId: "task_1",
      projectId: "proj_1",
      blueprintVersion: "1.0.0",
      objective: "Implement X",
      measurableOutcome: "X works",
      scope: ["src/x.ts"],
      outOfScope: [],
      requirements: ["R1"],
      technicalAssumptions: [],
      architecture: "modular",
      filesExpectedToChange: ["src/x.ts"],
      securityConsiderations: "none",
      implementationSteps: ["step 1"],
      acceptanceCriteria: ["AC1"],
      testPlan: "test",
      rollbackStrategy: "revert",
      approvalRequirements: [],
      expectedDeliverables: ["src/x.ts"],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      plannerInvocations: 0,
      reviewerInvocations: 0,
    };
    db.saveBlueprint("task_1", blueprint, "sha256:def");
    const got = db.getBlueprint("task_1");
    expect(got).toBeDefined();
    expect(got?.contentHash).toBe("sha256:def");
    expect(got?.blueprint.objective).toBe("Implement X");
  });
});
