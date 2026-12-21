/**
 * Unit tests for the Made in Zinjira dashboard auth/session store.
 */

import { describe, it, expect } from "vitest";
import { InMemorySessionStore, RateLimiter } from "../../../src/dashboard/auth.js";

describe("session store", () => {
  it("creates and retrieves a session", () => {
    const store = new InMemorySessionStore();
    const session = store.create("user_1", 3600_000);
    expect(session.id).toBeDefined();
    expect(session.userId).toBe("user_1");
    expect(session.csrfToken).toBeDefined();
    expect(session.revoked).toBe(false);

    const got = store.get(session.id);
    expect(got).toBeDefined();
    expect(got?.id).toBe(session.id);
  });

  it("isValid returns false for unknown session", () => {
    const store = new InMemorySessionStore();
    expect(store.isValid("nope")).toBe(false);
  });

  it("isValid returns false for revoked session", () => {
    const store = new InMemorySessionStore();
    const session = store.create("user_1", 3600_000);
    store.revoke(session.id);
    expect(store.isValid(session.id)).toBe(false);
  });

  it("revokeAllForUser revokes all sessions for a user", () => {
    const store = new InMemorySessionStore();
    store.create("user_1", 3600_000);
    store.create("user_1", 3600_000);
    store.create("user_2", 3600_000);
    const count = store.revokeAllForUser("user_1");
    expect(count).toBe(2);
    expect(store.isValid("user_1" as any)).toBe(false);
  });

  it("cleanup removes expired sessions", () => {
    const store = new InMemorySessionStore();
    store.create("user_1", 1); // 1ms TTL - already expired
    const now = Date.now() + 100;
    const removed = store.cleanup(now);
    expect(removed).toBe(1);
    expect(store.isValid("user_1" as any)).toBe(false);
  });
});

describe("rate limiter", () => {
  it("allows requests within the limit", () => {
    const limiter = new RateLimiter(3, 60_000);
    expect(limiter.check("ip_1").allowed).toBe(true);
    expect(limiter.check("ip_1").allowed).toBe(true);
    expect(limiter.check("ip_1").allowed).toBe(true);
  });

  it("denies requests over the limit", () => {
    const limiter = new RateLimiter(2, 60_000);
    limiter.check("ip_1");
    limiter.check("ip_1");
    expect(limiter.check("ip_1").allowed).toBe(false);
  });

  it("tracks different IPs separately", () => {
    const limiter = new RateLimiter(1, 60_000);
    expect(limiter.check("ip_1").allowed).toBe(true);
    expect(limiter.check("ip_2").allowed).toBe(true);
    expect(limiter.check("ip_1").allowed).toBe(false);
  });
});
