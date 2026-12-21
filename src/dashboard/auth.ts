/**
 * Made in Zinjira dashboard authentication and session management.
 *
 * Per docs/architecture/security-model.md §7.F:
 * - Authenticated sessions with secure session handling
 * - Session expiry and revocation
 * - CSRF protection
 * - Metadata-only audit logging (no secrets, no file contents)
 *
 * Sessions are in-memory (MVP). In production, this would be backed by
 * encrypted local storage with rotation.
 */

import crypto from "node:crypto";

export interface Session {
  id: string;
  userId: string;
  createdAt: number;
  expiresAt: number;
  revoked: boolean;
  csrfToken: string;
}

export interface SessionStore {
  create(userId: string, ttlMs: number): Session;
  get(id: string): Session | undefined;
  revoke(id: string): boolean;
  revokeAllForUser(userId: string): number;
  isValid(id: string): boolean;
  cleanup(now: number): number;
}

export class InMemorySessionStore implements SessionStore {
  private sessions = new Map<string, Session>();

  create(userId: string, ttlMs: number): Session {
    const now = Date.now();
    const session: Session = {
      id: crypto.randomBytes(16).toString("hex"),
      userId,
      createdAt: now,
      expiresAt: now + ttlMs,
      revoked: false,
      csrfToken: crypto.randomBytes(16).toString("hex"),
    };
    this.sessions.set(session.id, session);
    return session;
  }

  get(id: string): Session | undefined {
    return this.sessions.get(id);
  }

  revoke(id: string): boolean {
    const s = this.sessions.get(id);
    if (!s) return false;
    s.revoked = true;
    return true;
  }

  revokeAllForUser(userId: string): number {
    let count = 0;
    for (const s of this.sessions.values()) {
      if (s.userId === userId && !s.revoked) {
        s.revoked = true;
        count++;
      }
    }
    return count;
  }

  isValid(id: string): boolean {
    const s = this.sessions.get(id);
    if (!s || s.revoked) return false;
    return Date.now() < s.expiresAt;
  }

  cleanup(now: number): number {
    let count = 0;
    for (const [id, s] of this.sessions.entries()) {
      if (s.revoked || now >= s.expiresAt) {
        this.sessions.delete(id);
        count++;
      }
    }
    return count;
  }
}

/** Rate limiter: simple token bucket per IP. */
export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
}

export class RateLimiter {
  private buckets = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private maxRequests: number,
    private windowMs: number,
  ) {}

  check(ip: string): RateLimitResult {
    const now = Date.now();
    let bucket = this.buckets.get(ip);
    if (!bucket || now >= bucket.resetAt) {
      bucket = { count: 0, resetAt: now + this.windowMs };
      this.buckets.set(ip, bucket);
    }
    bucket.count++;
    const allowed = bucket.count <= this.maxRequests;
    return { allowed, remaining: Math.max(0, this.maxRequests - bucket.count) };
  }
}

export const DEFAULT_SESSION_TTL_MS = 30 * 60 * 1000; // 30 minutes
