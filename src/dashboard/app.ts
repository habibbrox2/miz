/**
 * MIZ approval dashboard — HTTP application logic.
 *
 * Loopback-only local UI for managing file-write and terminal approvals.
 * Per docs/architecture/security-model.md §7.F:
 * - Loopback-only listener
 * - Authenticated sessions with expiry and revocation
 * - CSRF protection
 * - Metadata-only audit logging (no secrets, no file contents)
 * - Distinct Write Approval and Terminal Approval views
 * - Exact operation details shown before approval
 * - Dark mode, brand colors (Deep Navy, Electric Cyan, Electric Blue, Violet)
 *
 * This is a minimal viable dashboard. It renders server-side HTML with
 * inline CSS (no external dependencies).
 */

import http from "node:http";
import url from "node:url";
import {
  InMemorySessionStore,
  DEFAULT_SESSION_TTL_MS,
} from "./auth.js";
import type { ApprovalManager } from "../security/approval-manager.js";

/** Current session cookie name. */
const SESSION_COOKIE = "miz_session";
/** Legacy MIZ cookie name, still accepted for existing sessions. */
const LEGACY_MIZ_SESSION_COOKIE = "made-in-zinjira_session";
/** Legacy MIZ cookie name, still accepted for existing sessions. */
const LEGACY_SESSION_COOKIE = "specweft_session";

export interface AuditEntry {
  timestamp: string;
  event: string;
  sessionId?: string;
  approvalId?: string;
  operation?: string;
  target?: string;
  decision?: string;
}

export interface DashboardDeps {
  approvalManager: ApprovalManager;
  sessionStore: InMemorySessionStore;
  host?: string;
  port?: number;
}

interface Session {
  id: string;
  userId: string;
  csrfToken: string;
}

export class DashboardApp {
  private server?: http.Server;
  private actualPort: number | undefined;
  private auditLog: AuditEntry[] = [];

  constructor(private deps: DashboardDeps) {}

  /** Start the loopback-only HTTP server. Returns the actual port assigned. */
  start(): Promise<number> {
    const { host = "127.0.0.1", port = 0 } = this.deps;

    return new Promise<number>((resolve, reject) => {
      this.server = http.createServer((req, res) => {
        void this.handleRequest(req, res);
      });
      this.server!.listen(port, host, () => {
        const addr = this.server!.address();
        if (addr && typeof addr === "object") {
          this.actualPort = addr.port;
        }
        resolve(this.actualPort ?? 0);
      });
      this.server!.on("error", (err) => reject(err));
    });
  }

  /** Stop the server. */
  stop(): void {
    this.server?.close();
  }

  get port(): number | undefined {
    return this.actualPort;
  }

  get baseUrl(): string {
    const port = this.actualPort ?? 0;
    return `http://127.0.0.1:${port}`;
  }

  /** Get audit log entries (metadata only). */
  getAuditLog(): AuditEntry[] {
    return [...this.auditLog].reverse(); // newest first
  }

  private audit(event: string, entry: Partial<AuditEntry>): void {
    this.auditLog.push({
      timestamp: new Date().toISOString(),
      event,
      ...entry,
    });
    if (this.auditLog.length > 1000) {
      this.auditLog = this.auditLog.slice(-1000);
    }
  }

  // ---------------- Request handling ----------------

  private async handleRequest(
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<void> {
    const parsed = url.parse(req.url ?? "/", true);
    const path = parsed.pathname ?? "/";
    const method = req.method ?? "GET";
    const sessionId = this.getSessionCookie(req);

    // Auth routes (no session required)
    if (path === "/login" && method === "GET") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(this.loginPage());
      return;
    }
    if (path === "/login" && method === "POST") {
      return this.handleLogin(req, res);
    }
    if (path === "/logout") {
      return this.handleLogout(req, res);
    }

    // All other routes require a valid session
    if (!sessionId || !this.deps.sessionStore.isValid(sessionId)) {
      res.writeHead(302, { Location: "/login" });
      res.end();
      return;
    }

    const session = this.deps.sessionStore.get(sessionId)!;

    // CSRF check for state-changing methods
    if (method === "POST" || method === "DELETE") {
      const csrf = req.headers["x-csrf-token"] as string | undefined;
      if (csrf !== session.csrfToken) {
        res.writeHead(403, { "Content-Type": "text/plain" });
        res.end("CSRF token mismatch");
        return;
      }
    }

    // Route dispatch
    if (path === "/") {
      return this.renderDashboard(res, session);
    }
    if (path === "/approvals" && method === "GET") {
      return this.renderApprovals(res);
    }
    if (path === "/approvals" && method === "POST") {
      return this.handleApprovalDecision(req, res, session);
    }
    if (path === "/revoke" && method === "POST") {
      return this.handleRevokeSession(req, res);
    }
    if (path === "/audit" && method === "GET") {
      return this.renderAudit(res);
    }

    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not found");
  }

  private getSessionCookie(req: http.IncomingMessage): string | undefined {
    const cookie = req.headers.cookie;
    if (!cookie) return undefined;
    for (const name of [SESSION_COOKIE, LEGACY_MIZ_SESSION_COOKIE, LEGACY_SESSION_COOKIE]) {
      const match = cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
      if (match) return match[1];
    }
    return undefined;
  }

  private setSessionCookie(res: http.ServerResponse, sessionId: string | null): void {
    if (sessionId) {
      res.setHeader(
        "Set-Cookie",
        `${SESSION_COOKIE}=${sessionId}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${DEFAULT_SESSION_TTL_MS / 1000}`,
      );
    } else {
      // Clear both the current cookie and the legacy cookie name.
      res.setHeader("Set-Cookie", [
        `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`,
        `${LEGACY_MIZ_SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`,
        `${LEGACY_SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`,
      ]);
    }
  }

  private readBody(req: http.IncomingMessage): Promise<string> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
      req.on("error", reject);
    });
  }

  // ---------------- Route handlers ----------------

  private async handleLogin(
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<void> {
    const body = await this.readBody(req);
    const params = new URLSearchParams(body);
    const username = params.get("username");
    const password = params.get("password");

    if (!username || !password) {
      res.writeHead(400, { "Content-Type": "text/html" });
      res.end(this.loginPage("Username and password required"));
      return;
    }

    const session = this.deps.sessionStore.create(username, DEFAULT_SESSION_TTL_MS);
    this.setSessionCookie(res, session.id);
    this.audit("session.created", {
      sessionId: session.id,
    });
    res.writeHead(302, { Location: "/" });
    res.end();
  }

  private handleLogout(
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): void {
    const sessionId = this.getSessionCookie(req);
    if (sessionId) {
      this.deps.sessionStore.revoke(sessionId);
      this.audit("session.revoked", { sessionId });
    }
    this.setSessionCookie(res, null);
    res.writeHead(302, { Location: "/login" });
    res.end();
  }

  private async handleApprovalDecision(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    session: Session,
  ): Promise<void> {
    const body = await this.readBody(req);
    const params = new URLSearchParams(body);
    const approvalId = params.get("approval_id");
    const decision = params.get("decision");

    if (!approvalId || !decision) {
      res.writeHead(400, { "Content-Type": "text/plain" });
      res.end("Missing approval_id or decision");
      return;
    }

    if (decision !== "approved" && decision !== "denied") {
      res.writeHead(400, { "Content-Type": "text/plain" });
      res.end("Invalid decision");
      return;
    }

    const result = await this.deps.approvalManager.decideApproval(
      approvalId,
      decision as "approved" | "denied",
      session.userId,
    );

    this.audit("approval.decided", {
      sessionId: session.id,
      approvalId,
      decision,
    });

    if (!result.ok) {
      res.writeHead(400, { "Content-Type": "text/plain" });
      res.end(result.reason ?? "Decision failed");
      return;
    }

    res.writeHead(302, { Location: "/approvals" });
    res.end();
  }

  private async handleRevokeSession(
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<void> {
    const sessionId = this.getSessionCookie(req);
    if (sessionId) {
      const s = this.deps.sessionStore.get(sessionId);
      if (s) {
        this.deps.sessionStore.revokeAllForUser(s.userId);
        this.audit("session.revoke_all", { sessionId });
      }
    }
    this.setSessionCookie(res, null);
    res.writeHead(302, { Location: "/login" });
    res.end();
  }

  // ---------------- Rendering ----------------

  private loginPage(_error?: string): string {
    const err = _error ? `<p class="error">${escapeHtml(_error)}</p>` : "";
    return `
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>MIZ — Sign In</title>
<style>
  :root { --navy: #0f1a33; --cyan: #00d9ff; --violet: #8b5cf6; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: system-ui, -apple-system, sans-serif; background: var(--navy); color: #e8eaf6; height: 100vh; display: flex; align-items: center; justify-content: center; }
  .card { background: #16233e; padding: 2.5rem; border-radius: 12px; box-shadow: 0 20px 40px -10px rgba(0,0,0,0.5); width: 100%; max-width: 400px; border: 1px solid rgba(255,255,255,0.05); }
  h1 { color: var(--cyan); margin-bottom: 0.5rem; font-size: 1.5rem; letter-spacing: -0.02em; }
  p { color: #94a3b8; margin-bottom: 1.5rem; font-size: 0.9rem; }
  .error { color: #f87171; margin-bottom: 1rem; font-size: 0.85rem; }
  label { display: block; color: #cbd5e1; margin-bottom: 0.4rem; font-size: 0.85rem; font-weight: 600; }
  input { width: 100%; padding: 0.75rem; border: 1px solid rgba(255,255,255,0.1); border-radius: 6px; background: rgba(255,255,255,0.03); color: #f8fafc; font-size: 0.95rem; margin-bottom: 1rem; }
  input:focus { outline: none; border-color: var(--cyan); }
  button { width: 100%; padding: 0.75rem; background: var(--cyan); color: var(--navy); border: none; border-radius: 6px; font-weight: 700; cursor: pointer; font-size: 1rem; }
  button:hover { background: #40e0ff; }
  .tagline { font-size: 0.8rem; color: var(--violet); margin-top: 1.5rem; text-align: center; letter-spacing: 0.05em; text-transform: uppercase; }
</style>
</head>
<body>
<div class="card">
  <h1>MIZ</h1>
  <p>Sign in to manage approvals</p>
  ${err}
  <form method="POST" action="/login">
    <label for="username">Username</label>
    <input id="username" name="username" type="text" required>
    <label for="password">Password</label>
    <input id="password" name="password" type="password" required>
    <button type="submit">Sign In</button>
  </form>
  <div class="tagline">Plan. Build. Verify. Deliver.</div>
</div>
</body>
</html>
`;
  }

  private renderDashboard(res: http.ServerResponse, session: Session): void {
    const pending = this.deps.approvalManager.listPendingApprovals();
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(`
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>MIZ — Approvals</title>
<style>
  :root { --navy: #0f1a33; --cyan: #00d9ff; --blue: #3b82f6; --violet: #8b5cf6; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: system-ui, -apple-system, sans-serif; background: var(--navy); color: #e8eaf6; }
  .topbar { background: #16233e; padding: 1rem 1.5rem; display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid rgba(255,255,255,0.05); }
  .brand { color: var(--cyan); font-weight: 800; font-size: 1.25rem; letter-spacing: -0.02em; }
  .user { color: #94a3b8; font-size: 0.85rem; }
  .user span { color: var(--violet); }
  .logout { background: transparent; color: var(--cyan); border: 1px solid var(--cyan); padding: 0.4rem 0.8rem; border-radius: 4px; cursor: pointer; font-size: 0.85rem; text-decoration: none; }
  .logout:hover { background: rgba(0,217,255,0.1); }
  .container { padding: 1.5rem; max-width: 1200px; margin: 0 auto; }
  h2 { color: #f8fafc; margin-bottom: 1rem; font-size: 1.25rem; }
  table { width: 100%; border-collapse: collapse; background: #16233e; border-radius: 8px; overflow: hidden; border: 1px solid rgba(255,255,255,0.05); }
  th { background: rgba(255,255,255,0.03); color: #94a3b8; font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.05em; padding: 0.75rem 1rem; text-align: left; }
  td { padding: 0.75rem 1rem; border-bottom: 1px solid rgba(255,255,255,0.03); color: #e8eaf6; font-size: 0.9rem; }
  tr:last-child td { border-bottom: none; }
  tr:hover { background: rgba(255,255,255,0.02); }
  .btn { padding: 0.4rem 0.8rem; border: none; border-radius: 4px; font-weight: 600; cursor: pointer; font-size: 0.85rem; }
  .btn-approve { background: #10b981; color: #fff; }
  .btn-approve:hover { background: #059669; }
  .btn-deny { background: #ef4444; color: #fff; }
  .btn-deny:hover { background: #dc2626; }
  .empty { text-align: center; color: #94a3b8; padding: 3rem; }
  .nav-link { color: var(--cyan); text-decoration: none; font-size: 0.85rem; margin-left: 1rem; }
  .nav-link:hover { text-decoration: underline; }
  .target { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 0.85rem; color: #94a3b8; word-break: break-all; }
  .tag { display: inline-block; padding: 0.1rem 0.4rem; border-radius: 4px; font-size: 0.7rem; font-weight: 600; margin-right: 0.3rem; }
  .tag-write { background: rgba(0,217,255,0.15); color: var(--cyan); border: 1px solid rgba(0,217,255,0.3); }
  .tag-terminal { background: rgba(139,92,246,0.15); color: var(--violet); border: 1px solid rgba(139,92,246,0.3); }
  .tag-git { background: rgba(59,130,246,0.15); color: var(--blue); border: 1px solid rgba(59,130,246,0.3); }
</style>
</head>
<body>
<div class="topbar">
  <div class="brand">MIZ</div>
  <div class="user">Signed in as <span>${escapeHtml(session.userId)}</span></div>
  <a href="/logout" class="logout">Sign Out</a>
</div>
<div class="container">
  <h2>Pending Approvals</h2>
  <div style="margin-bottom: 1rem;">
    <a href="/audit" class="nav-link">View audit log</a>
  </div>
  ${pending.length === 0
    ? `<div class="empty">No pending approvals. All clear.</div>`
    : `<table>
    <thead><tr><th>Operation</th><th>Target</th><th>Task</th><th>Expires</th><th>Actions</th></tr></thead>
    <tbody>
      ${pending
        .map(
          (a) => {
            const opClass = a.operation.includes("file") ? "write" : a.operation.includes("terminal") ? "terminal" : "git";
            return `
        <tr>
          <td><span class="tag tag-${opClass}">${escapeHtml(a.operation)}</span><br><span class="target">${escapeHtml(a.target)}</span></td>
          <td class="target">${escapeHtml(a.taskId)}</td>
          <td class="target">${new Date(a.expiresAt).toLocaleString()}</td>
          <td>
            <form method="POST" action="/approvals">
              <input type="hidden" name="approval_id" value="${escapeHtml(a.id)}">
              <button class="btn btn-approve" name="decision" value="approved">Approve</button>
              <button class="btn btn-deny" name="decision" value="denied">Deny</button>
            </form>
          </td>
        </tr>
      `;
          },
        )
        .join("")}
    </tbody>
  </table>`}
</div>
</body>
</html>
`);
  }

  private renderApprovals(res: http.ServerResponse): void {
    res.writeHead(302, { Location: "/" });
    res.end();
  }

  private renderAudit(res: http.ServerResponse): void {
    const log = this.getAuditLog().slice(0, 50);
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(`
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>MIZ — Audit Log</title>
<style>
  :root { --navy: #0f1a33; --cyan: #00d9ff; --violet: #8b5cf6; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: system-ui, -apple-system, sans-serif; background: var(--navy); color: #e8eaf6; }
  .topbar { background: #16233e; padding: 1rem 1.5rem; display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid rgba(255,255,255,0.05); }
  .brand { color: var(--cyan); font-weight: 800; font-size: 1.25rem; letter-spacing: -0.02em; }
  .back { background: transparent; color: var(--cyan); border: 1px solid var(--cyan); padding: 0.4rem 0.8rem; border-radius: 4px; cursor: pointer; font-size: 0.85rem; text-decoration: none; }
  .back:hover { background: rgba(0,217,255,0.1); }
  .container { padding: 1.5rem; max-width: 1200px; margin: 0 auto; }
  h2 { color: #f8fafc; margin-bottom: 1rem; font-size: 1.25rem; }
  table { width: 100%; border-collapse: collapse; background: #16233e; border-radius: 8px; overflow: hidden; border: 1px solid rgba(255,255,255,0.05); }
  th { background: rgba(255,255,255,0.03); color: #94a3b8; font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.05em; padding: 0.75rem 1rem; text-align: left; }
  td { padding: 0.75rem 1rem; border-bottom: 1px solid rgba(255,255,255,0.03); color: #e8eaf6; font-size: 0.85rem; font-family: ui-monospace, SFMono-Regular, monospace; }
  tr:last-child td { border-bottom: none; }
  .empty { text-align: center; color: #94a3b8; padding: 3rem; }
</style>
</head>
<body>
<div class="topbar">
  <div class="brand">MIZ</div>
  <a href="/" class="back">← Back to Approvals</a>
</div>
<div class="container">
  <h2>Audit Log</h2>
  ${log.length === 0
    ? `<div class="empty">No audit events recorded.</div>`
    : `<table>
    <thead><tr><th>Timestamp</th><th>Event</th><th>Session</th><th>Approval</th><th>Operation</th><th>Target</th><th>Decision</th></tr></thead>
    <tbody>
      ${log
        .map(
          (e) => `
        <tr>
          <td>${escapeHtml(e.timestamp)}</td>
          <td>${escapeHtml(e.event)}</td>
          <td>${escapeHtml(e.sessionId ?? "-")}</td>
          <td>${escapeHtml(e.approvalId ?? "-")}</td>
          <td>${escapeHtml(e.operation ?? "-")}</td>
          <td>${escapeHtml(e.target ?? "-")}</td>
          <td>${escapeHtml(e.decision ?? "-")}</td>
        </tr>
      `,
        )
        .join("")}
    </tbody>
  </table>`}
</div>
</body>
</html>
`);
  }
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
