/**
 * Made in Zinjira persistence layer.
 *
 * Local SQLite metadata store via sql.js (pure-JS, no native build tooling).
 * Per docs/architecture/overview.md §46: "SQLite for task and approval metadata."
 *
 * The database lives in memory by default and can be exported to a file for
 * durability. All task, project, agent-session, and approval records are stored
 * here. Metadata only — never secrets or full file contents.
 */

import initSqlJs from "sql.js";
import fs from "node:fs";
import { dirname, join } from "node:path";
import { withCrossProcessFileLock } from "./cross-process-lock.js";

let sqlCtor: any = null;

/** Lazily load sql.js with its WASM binary. */
async function getSqlModule(): Promise<any> {
  if (sqlCtor) return sqlCtor;
  const SQL = await initSqlJs({
    locateFile: (file: string) =>
      join(process.cwd(), "node_modules", "sql.js", "dist", file),
  });
  sqlCtor = SQL;
  return SQL;
}

/** Synchronously access the loaded sql.js constructor (must be initialized first). */
function getSqlModuleSync(): any {
  if (!sqlCtor) throw new Error("sql.js not loaded; call init() first");
  return sqlCtor;
}

interface DbRow {
  [key: string]: unknown;
}

type SqlValue = string | number | null | boolean;

export interface SqlPersistenceOptions {
  /** Optional file path for automatic load/save persistence (e.g. runtime/made-in-zinjira.db). */
  dbPath?: string;
}

export class SqlPersistence {
  private db: any = null;
  private initialized = false;
  private dbPath?: string;

  constructor(options: SqlPersistenceOptions = {}) {
    this.dbPath = options.dbPath;
  }

  async init(dbPathOverride?: string): Promise<void> {
    if (this.initialized) return;
    if (dbPathOverride) this.dbPath = dbPathOverride;
    const SQL = await getSqlModule();
    const initialize = () => {
    if (this.dbPath && fs.existsSync(this.dbPath)) {
      const existing = fs.readFileSync(this.dbPath);
      this.db = new SQL.Database(new Uint8Array(existing));
    } else {
      this.db = new SQL.Database();
    }
    this.exec(`
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        root_path TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        classification TEXT NOT NULL,
        status TEXT NOT NULL,
        priority TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        blueprint_hash TEXT,
        planner_invocations INTEGER NOT NULL DEFAULT 0,
        reviewer_invocations INTEGER NOT NULL DEFAULT 0,
        error TEXT,
        FOREIGN KEY (project_id) REFERENCES projects(id)
      );
      CREATE TABLE IF NOT EXISTS agent_sessions (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        agent TEXT NOT NULL,
        executable_path TEXT NOT NULL,
        native_session_id TEXT,
        version TEXT,
        cwd TEXT NOT NULL,
        started_at TEXT,
        exited_at TEXT,
        exit_code INTEGER,
        terminated INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (task_id) REFERENCES tasks(id)
      );
      CREATE TABLE IF NOT EXISTS approvals (
        id TEXT PRIMARY KEY,
        nonce TEXT NOT NULL UNIQUE,
        user_id TEXT NOT NULL,
        session_id TEXT NOT NULL,
        task_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        agent_session_id TEXT NOT NULL,
        policy_version TEXT NOT NULL,
        operation TEXT NOT NULL,
        target TEXT NOT NULL,
        arguments TEXT NOT NULL DEFAULT '[]',
        working_directory TEXT NOT NULL,
        content_sha256 TEXT,
        expected_target_state TEXT,
        purpose TEXT NOT NULL,
        risk_summary TEXT NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        max_uses INTEGER NOT NULL DEFAULT 1,
        decision TEXT NOT NULL DEFAULT 'pending',
        decided_at TEXT,
        decided_by TEXT,
        consumed_at TEXT,
        revoked_at TEXT,
        failure_reason TEXT
      );
      CREATE TABLE IF NOT EXISTS blueprints (
        task_id TEXT PRIMARY KEY,
        version TEXT NOT NULL,
        content_hash TEXT,
        content TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (task_id) REFERENCES tasks(id)
      );
      CREATE TABLE IF NOT EXISTS audit_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        timestamp TEXT NOT NULL,
        event TEXT NOT NULL,
        task_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        agent_session_id TEXT,
        approval_id TEXT,
        operation TEXT,
        target TEXT,
        content_sha256 TEXT,
        decision TEXT,
        reason TEXT,
        result TEXT
      );
    `);
    const agentSessionColumns = this.queryUnlocked("PRAGMA table_info(agent_sessions)")
      .map((row) => row.name as string);
    if (!agentSessionColumns.includes("native_session_id")) {
      this.exec("ALTER TABLE agent_sessions ADD COLUMN native_session_id TEXT");
    }
    this.initialized = true;
    this.flushIfFileBacked();
    };
    if (this.dbPath) {
      withCrossProcessFileLock(`${this.dbPath}.lock`, initialize);
    } else {
      initialize();
    }
  }

  private exec(sql: string): void {
    if (!this.db) throw new Error("Persistence not initialized");
    this.db.exec(sql);
  }

  private query(sql: string, params: SqlValue[] = []): DbRow[] {
    if (this.dbPath) {
      return withCrossProcessFileLock(`${this.dbPath}.lock`, () => {
        this.reloadFromDisk();
        return this.queryUnlocked(sql, params);
      });
    }
    return this.queryUnlocked(sql, params);
  }

  private queryUnlocked(sql: string, params: SqlValue[] = []): DbRow[] {
    if (!this.db) throw new Error("Persistence not initialized");
    const stmt = this.db.prepare(sql);
    const rows: DbRow[] = [];
    try {
      stmt.bind(params);
      while (stmt.step()) {
        rows.push(stmt.getAsObject());
      }
    } finally {
      stmt.free();
    }
    return rows;
  }

  private run(sql: string, params: SqlValue[] = []): number {
    if (this.dbPath) {
      return withCrossProcessFileLock(`${this.dbPath}.lock`, () => {
        this.reloadFromDisk();
        return this.runUnlocked(sql, params);
      });
    }
    return this.runUnlocked(sql, params);
  }

  private runUnlocked(sql: string, params: SqlValue[] = []): number {
    if (!this.db) throw new Error("Persistence not initialized");
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(params);
      stmt.step();
    } finally {
      stmt.free();
    }
    const modified = typeof this.db.getRowsModified === "function" ? this.db.getRowsModified() : 0;
    this.flushIfFileBacked();
    return modified;
  }

  /** Reload the latest atomically-replaced database snapshot while holding the file lock. */
  private reloadFromDisk(): void {
    if (!this.dbPath || !this.initialized || !fs.existsSync(this.dbPath)) return;
    const SQL = getSqlModuleSync();
    const existing = fs.readFileSync(this.dbPath);
    if (this.db) this.db.close();
    this.db = new SQL.Database(new Uint8Array(existing));
  }

  /** Persist database to disk atomically when dbPath is configured. */
  flushIfFileBacked(): void {
    if (!this.dbPath || !this.db) return;
    const dir = dirname(this.dbPath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${this.dbPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, this.db.export());
    fs.renameSync(tmpPath, this.dbPath);
  }

  /** Export the database to a Uint8Array for file persistence. */
  export(): Uint8Array {
    if (!this.db) throw new Error("Persistence not initialized");
    return this.db.export();
  }

  /** Load database from a previously exported Uint8Array. */
  load(data: Uint8Array): void {
    const SQL = getSqlModuleSync();
    const tmp = new SQL.Database(data);
    this.db = tmp;
    this.initialized = true;
  }

  // ---------------- Projects ----------------

  createProject(project: ProjectImport): void {
    this.run(
      `INSERT INTO projects (id, root_path, name, description, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        project.id,
        project.rootPath,
        project.name,
        project.description ?? null,
        project.createdAt.toISOString(),
        project.updatedAt.toISOString(),
      ],
    );
  }

  getProject(id: string): ProjectImport | undefined {
    const rows = this.query(`SELECT * FROM projects WHERE id = ?`, [id]);
    if (rows.length === 0) return undefined;
    const r = rows[0];
    return {
      id: r.id as string,
      rootPath: r.root_path as string,
      name: r.name as string,
      description: (r.description as string) ?? undefined,
      createdAt: new Date(r.created_at as string),
      updatedAt: new Date(r.updated_at as string),
    };
  }

  // ---------------- Tasks ----------------

  createTask(task: TaskImport): void {
    this.run(
      `INSERT INTO tasks (id, project_id, title, description, classification, status, priority,
        created_at, updated_at, blueprint_hash, planner_invocations, reviewer_invocations, error)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        task.id,
        task.projectId,
        task.title,
        task.description,
        task.classification,
        task.status,
        task.priority,
        task.createdAt,
        task.updatedAt,
        task.blueprintHash ?? null,
        task.plannerInvocations,
        task.reviewerInvocations ?? 0,
        task.error ?? null,
      ],
    );
  }

  getTask(id: string): TaskImport | undefined {
    const rows = this.query(`SELECT * FROM tasks WHERE id = ?`, [id]);
    if (rows.length === 0) return undefined;
    return this.rowToTask(rows[0]);
  }

  listTasks(filter?: { status?: string; projectId?: string }): TaskImport[] {
    let sql = `SELECT * FROM tasks`;
    const params: SqlValue[] = [];
    const clauses: string[] = [];
    if (filter?.status) {
      clauses.push(`status = ?`);
      params.push(filter.status);
    }
    if (filter?.projectId) {
      clauses.push(`project_id = ?`);
      params.push(filter.projectId);
    }
    if (clauses.length > 0) sql += ` WHERE ` + clauses.join(` AND `);
    sql += ` ORDER BY created_at DESC`;
    return this.query(sql, params).map((r) => this.rowToTask(r));
  }

  updateTask(task: Partial<TaskImport> & { id: string }): void {
    const sets: string[] = [];
    const params: SqlValue[] = [];
    const setField = (value: unknown, col: string) => {
      if (value === undefined) return;
      sets.push(`${col} = ?`);
      params.push(value as SqlValue);
    };
    setField(task.title, "title");
    setField(task.description, "description");
    setField(task.classification, "classification");
    setField(task.status, "status");
    setField(task.priority, "priority");
    setField(task.updatedAt, "updated_at");
    setField(task.blueprintHash, "blueprint_hash");
    setField(task.plannerInvocations, "planner_invocations");
    setField(task.reviewerInvocations, "reviewer_invocations");
    setField(task.error, "error");
    if (sets.length === 0) return;
    params.push(task.id);
    this.run(`UPDATE tasks SET ${sets.join(", ")} WHERE id = ?`, params);
  }

  deleteTask(id: string): void {
    this.run(`DELETE FROM tasks WHERE id = ?`, [id]);
  }

  private rowToTask(row: DbRow): TaskImport {
    return {
      id: row.id as string,
      projectId: row.project_id as string,
      title: row.title as string,
      description: row.description as string,
      classification: row.classification as TaskImport["classification"],
      status: row.status as TaskImport["status"],
      priority: row.priority as TaskImport["priority"],
      createdAt: row.created_at as string,
      updatedAt: row.updated_at as string,
      blueprintHash: (row.blueprint_hash as string) ?? undefined,
      plannerInvocations: (row.planner_invocations as number) ?? 0,
      reviewerInvocations: (row.reviewer_invocations as number) ?? undefined,
      error: (row.error as string) ?? undefined,
    };
  }

  // ---------------- Agent sessions ----------------

  createAgentSession(session: AgentSessionImport): void {
    this.run(
      `INSERT INTO agent_sessions (id, task_id, agent, executable_path, native_session_id, version, cwd,
        started_at, exited_at, exit_code, terminated)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        session.id,
        session.taskId,
        session.agent,
        session.executablePath,
        session.nativeSessionId ?? null,
        session.version ?? null,
        session.cwd,
        session.startedAt ?? null,
        session.exitedAt ?? null,
        session.exitCode ?? null,
        session.terminated ? 1 : 0,
      ],
    );
  }

  updateAgentSession(session: Partial<AgentSessionImport> & { id: string }): void {
    const sets: string[] = [];
    const params: SqlValue[] = [];
    const setField = (value: unknown, col: string) => {
      if (value === undefined) return;
      sets.push(`${col} = ?`);
      params.push(value as SqlValue);
    };
    setField(session.taskId, "task_id");
    setField(session.agent, "agent");
    setField(session.executablePath, "executable_path");
    setField(session.nativeSessionId, "native_session_id");
    setField(session.version, "version");
    setField(session.cwd, "cwd");
    setField(session.startedAt, "started_at");
    setField(session.exitedAt, "exited_at");
    setField(session.exitCode, "exit_code");
    setField(session.terminated ?? false, "terminated");
    if (sets.length === 0) return;
    params.push(session.id);
    this.run(`UPDATE agent_sessions SET ${sets.join(", ")} WHERE id = ?`, params);
  }

  getAgentSessionsForTask(taskId: string): AgentSessionImport[] {
    return this.query(`SELECT * FROM agent_sessions WHERE task_id = ?`, [taskId]).map(
      (r) => ({
        id: r.id as string,
        taskId: r.task_id as string,
        agent: r.agent as AgentSessionImport["agent"],
        executablePath: r.executable_path as string,
        nativeSessionId: (r.native_session_id as string) ?? undefined,
        version: (r.version as string) ?? undefined,
        cwd: r.cwd as string,
        startedAt: (r.started_at as string) ?? undefined,
        exitedAt: (r.exited_at as string) ?? undefined,
        exitCode: (r.exit_code as number) ?? undefined,
        terminated: (r.terminated as number) === 1,
      }),
    );
  }

  // ---------------- Approvals ----------------

  createApproval(approval: ApprovalImport): void {
    this.run(
      `INSERT INTO approvals (id, nonce, user_id, session_id, task_id, project_id,
        agent_session_id, policy_version, operation, target, arguments, working_directory,
        content_sha256, expected_target_state, purpose, risk_summary, created_at,
        expires_at, max_uses, decision, decided_at, decided_by, consumed_at, revoked_at,
        failure_reason)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        approval.id,
        approval.nonce,
        approval.userId,
        approval.sessionId,
        approval.taskId,
        approval.projectId,
        approval.agentSessionId,
        approval.policyVersion,
        approval.operation,
        approval.target,
        JSON.stringify(approval.arguments),
        approval.workingDirectory,
        approval.contentSha256 ?? null,
        approval.expectedTargetState ?? null,
        approval.purpose,
        approval.riskSummary,
        approval.createdAt,
        approval.expiresAt,
        approval.maxUses,
        approval.decision,
        approval.decidedAt ?? null,
        approval.decidedBy ?? null,
        approval.consumedAt ?? null,
        approval.revokedAt ?? null,
        approval.failureReason ?? null,
      ],
    );
  }

  getApproval(id: string): ApprovalImport | undefined {
    const rows = this.query(`SELECT * FROM approvals WHERE id = ?`, [id]);
    if (rows.length === 0) return undefined;
    return this.rowToApproval(rows[0]);
  }

  getApprovalsForTask(taskId: string): ApprovalImport[] {
    return this.query(`SELECT * FROM approvals WHERE task_id = ? ORDER BY created_at DESC`, [taskId]).map(
      (r) => this.rowToApproval(r),
    );
  }

  listApprovals(filter?: {
    taskId?: string;
    sessionId?: string;
    decision?: ApprovalImport["decision"];
  }): ApprovalImport[] {
    let sql = `SELECT * FROM approvals`;
    const params: SqlValue[] = [];
    const clauses: string[] = [];
    if (filter?.taskId) {
      clauses.push(`task_id = ?`);
      params.push(filter.taskId);
    }
    if (filter?.sessionId) {
      clauses.push(`session_id = ?`);
      params.push(filter.sessionId);
    }
    if (filter?.decision) {
      clauses.push(`decision = ?`);
      params.push(filter.decision);
    }
    if (clauses.length > 0) sql += ` WHERE ` + clauses.join(` AND `);
    sql += ` ORDER BY created_at DESC`;
    return this.query(sql, params).map((r) => this.rowToApproval(r));
  }

  /**
   * Atomically mark an approved approval as consumed iff it is currently
   * in `approved` state and its nonce matches. Returns true if consumed.
   */
  consumeApprovalAtomic(id: string, nonce: string, consumedAt: string): boolean {
    const modified = this.run(
      `UPDATE approvals SET decision = 'consumed', consumed_at = ?
       WHERE id = ? AND nonce = ? AND decision = 'approved'`,
      [consumedAt, id, nonce],
    );
    return modified === 1;
  }

  /** Expire all pending approvals whose expires_at <= nowIso. */
  expirePastDueApprovals(nowIso: string): number {
    return this.run(
      `UPDATE approvals SET decision = 'expired', failure_reason = 'Approval expired'
       WHERE decision = 'pending' AND expires_at <= ?`,
      [nowIso],
    );
  }

  /** Cancel all pending or approved approvals belonging to a revoked session. */
  revokeApprovalsForSession(sessionId: string, revokedAt: string): number {
    return this.run(
      `UPDATE approvals SET decision = 'cancelled', revoked_at = ?, failure_reason = 'Session revoked'
       WHERE session_id = ? AND decision IN ('pending', 'approved')`,
      [revokedAt, sessionId],
    );
  }

  // ---------------- Audit events (metadata-only) ----------------

  appendAuditEvent(entry: AuditEventImport): void {
    this.run(
      `INSERT INTO audit_events (timestamp, event, task_id, project_id, agent_session_id,
        approval_id, operation, target, content_sha256, decision, reason, result)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        entry.timestamp,
        entry.event,
        entry.taskId,
        entry.projectId,
        entry.agentSessionId ?? null,
        entry.approvalId ?? null,
        entry.operation ?? null,
        entry.target ?? null,
        entry.contentSha256 ?? null,
        entry.decision ?? null,
        entry.reason ?? null,
        entry.result ?? null,
      ],
    );
  }

  getAuditEvents(taskId?: string, limit = 200): AuditEventImport[] {
    const sql = taskId
      ? `SELECT * FROM audit_events WHERE task_id = ? ORDER BY id DESC LIMIT ?`
      : `SELECT * FROM audit_events ORDER BY id DESC LIMIT ?`;
    const params: SqlValue[] = taskId ? [taskId, limit] : [limit];
    return this.query(sql, params).map((r) => ({
      timestamp: r.timestamp as string,
      event: r.event as string,
      taskId: r.task_id as string,
      projectId: r.project_id as string,
      agentSessionId: (r.agent_session_id as string) ?? undefined,
      approvalId: (r.approval_id as string) ?? undefined,
      operation: (r.operation as string) ?? undefined,
      target: (r.target as string) ?? undefined,
      contentSha256: (r.content_sha256 as string) ?? undefined,
      decision: (r.decision as string) ?? undefined,
      reason: (r.reason as string) ?? undefined,
      result: (r.result as "success" | "failure") ?? undefined,
    }));
  }

  updateApproval(approval: Partial<ApprovalImport> & { id: string }): void {
    const sets: string[] = [];
    const params: SqlValue[] = [];
    const setField = (value: unknown, col: string) => {
      if (value === undefined) return;
      sets.push(`${col} = ?`);
      params.push(value as SqlValue);
    };
    setField(approval.decision, "decision");
    setField(approval.decidedAt, "decided_at");
    setField(approval.decidedBy, "decided_by");
    setField(approval.consumedAt, "consumed_at");
    setField(approval.revokedAt, "revoked_at");
    setField(approval.failureReason, "failure_reason");
    if (sets.length === 0) return;
    params.push(approval.id);
    this.run(`UPDATE approvals SET ${sets.join(", ")} WHERE id = ?`, params);
  }

  private rowToApproval(row: DbRow): ApprovalImport {
    return {
      id: row.id as string,
      nonce: row.nonce as string,
      userId: row.user_id as string,
      sessionId: row.session_id as string,
      taskId: row.task_id as string,
      projectId: row.project_id as string,
      agentSessionId: row.agent_session_id as string,
      policyVersion: row.policy_version as string,
      operation: row.operation as ApprovalImport["operation"],
      target: row.target as string,
      arguments: ((JSON.parse(row.arguments as string) as unknown[]) as
        | readonly string[]
        | undefined) ?? [],
      workingDirectory: row.working_directory as string,
      contentSha256: (row.content_sha256 as string) ?? undefined,
      expectedTargetState: (row.expected_target_state as string) ?? undefined,
      purpose: row.purpose as string,
      riskSummary: row.risk_summary as string,
      createdAt: row.created_at as string,
      expiresAt: row.expires_at as string,
      maxUses: ((row.max_uses as number) ?? 1) as ApprovalImport["maxUses"],
      decision: row.decision as ApprovalImport["decision"],
      decidedAt: (row.decided_at as string) ?? undefined,
      decidedBy: (row.decided_by as string) ?? undefined,
      consumedAt: (row.consumed_at as string) ?? undefined,
      revokedAt: (row.revoked_at as string) ?? undefined,
      failureReason: (row.failure_reason as string) ?? undefined,
    };
  }

  // ---------------- Blueprints ----------------

  saveBlueprint(
    taskId: string,
    blueprint: BlueprintImport,
    contentHash: string,
  ): void {
    const now = new Date().toISOString();
    this.run(
      `INSERT OR REPLACE INTO blueprints (task_id, version, content_hash, content, created_at, updated_at)
       VALUES (?, ?, ?, ?, COALESCE((SELECT created_at FROM blueprints WHERE task_id = ?), ?), ?)`,
      [
        taskId,
        blueprint.blueprintVersion,
        contentHash,
        JSON.stringify(blueprint),
        taskId,
        now,
        now,
      ],
    );
  }

  getBlueprint(taskId: string): {
    blueprint: BlueprintImport;
    contentHash: string;
  } | undefined {
    const rows = this.query(
      `SELECT version, content_hash, content FROM blueprints WHERE task_id = ?`,
      [taskId],
    );
    if (rows.length === 0) return undefined;
    const r = rows[0];
    return {
      blueprint: JSON.parse(r.content as string) as BlueprintImport,
      contentHash: r.content_hash as string,
    };
  }

  close(): void {
    if (this.db) {
      this.db.close();
      this.db = null;
      this.initialized = false;
    }
  }
}

// ----- Import-friendly local types (avoid circular deps with task-types) -----

export interface ProjectImport {
  id: string;
  rootPath: string;
  name: string;
  description?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface TaskImport {
  id: string;
  projectId: string;
  title: string;
  description: string;
  classification: "small" | "medium" | "complex" | "critical";
  status:
    | "CREATED"
    | "ANALYZING"
    | "BLUEPRINT_PENDING"
    | "BLUEPRINT_APPROVED"
    | "WORKSPACE_READY"
    | "IMPLEMENTATION_PENDING"
    | "IMPLEMENTING"
    | "VERIFICATION_PENDING"
    | "VERIFYING"
    | "REVIEW_PENDING"
    | "COMPLETED"
    | "FAILED"
    | "CANCELLED";
  priority: "low" | "normal" | "high";
  createdAt: string;
  updatedAt: string;
  blueprintHash?: string;
  plannerInvocations: number;
  reviewerInvocations?: number;
  error?: string;
}

export interface AgentSessionImport {
  id: string;
  taskId: string;
  agent: "opencode" | "codex" | "claude";
  executablePath: string;
  nativeSessionId?: string;
  version?: string;
  cwd: string;
  startedAt?: string;
  exitedAt?: string;
  exitCode?: number;
  terminated: boolean;
}

export interface ApprovalImport {
  id: string;
  nonce: string;
  userId: string;
  sessionId: string;
  taskId: string;
  projectId: string;
  agentSessionId: string;
  policyVersion: string;
  operation:
    | "file.write"
    | "file.move"
    | "terminal.execute"
    | "git.commit"
    | "git.push"
    | "git.merge"
    | "git.remote.change"
    | "network.egress"
    | "file.delete";
  target: string;
  arguments: readonly string[];
  workingDirectory: string;
  contentSha256?: string;
  expectedTargetState?: string;
  purpose: string;
  riskSummary: string;
  createdAt: string;
  expiresAt: string;
  maxUses: 1;
  decision:
    | "proposed"
    | "pending"
    | "approved"
    | "denied"
    | "expired"
    | "consumed"
    | "cancelled";
  decidedAt?: string;
  decidedBy?: string;
  consumedAt?: string;
  revokedAt?: string;
  failureReason?: string;
}

export interface BlueprintImport {
  taskId: string;
  projectId: string;
  blueprintVersion: string;
  contentHash?: string;
  objective: string;
  measurableOutcome: string;
  scope: string[];
  outOfScope: string[];
  requirements: string[];
  technicalAssumptions: string[];
  architecture: string;
  filesExpectedToChange: string[];
  securityConsiderations: string;
  implementationSteps: string[];
  acceptanceCriteria: string[];
  testPlan: string;
  rollbackStrategy: string;
  approvalRequirements: Array<{
    operation: "file.write" | "terminal.execute";
    target: string;
    reason: string;
  }>;
  expectedDeliverables: string[];
  createdAt: string;
  updatedAt: string;
  plannerInvocations: number;
  reviewerInvocations: number;
}

export interface AuditEventImport {
  timestamp: string;
  event: string;
  taskId: string;
  projectId: string;
  agentSessionId?: string;
  approvalId?: string;
  operation?: string;
  target?: string;
  contentSha256?: string;
  decision?: string;
  reason?: string;
  result?: "success" | "failure";
}
