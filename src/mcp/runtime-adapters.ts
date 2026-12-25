/**
 * Trusted production adapters for the MCP runtime:
 * - cryptographic identity token verification (HS256 JWT)
 * - durable append-only audit sink (JSON Lines with fsync)
 * - ApprovalManager-backed authorization gate for MCPIntegration
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { ApprovalClass } from "../security/approval-types.js";
import type { ApprovalManager, ApprovalConsumeBinding } from "../security/approval-manager.js";
import type { IdentityTokenVerifier, TokenValidationResult } from "../identity/identity-provider.js";
import type { AuditEvent } from "../audit/audit-logger.js";
import type { MCPAuthorizationGate } from "../tool-registry.js";

function decodeBase64UrlJson(segment: string): unknown {
  return JSON.parse(Buffer.from(segment, "base64url").toString("utf8"));
}

/**
 * Create a trusted cryptographic token verifier for HS256 JWTs.
 * The verifier checks the signature, subject, issuer, expiry and optional audience.
 * IdentityProvider additionally enforces provider issuer and session bindings.
 */
export function createHmacJwtVerifier(secret: string): IdentityTokenVerifier {
  if (typeof secret !== "string" || secret.length < 16) {
    throw new Error("HMAC token verifier requires a secret of at least 16 characters");
  }
  const key = Buffer.from(secret, "utf8");
  return (provider, token): TokenValidationResult => {
    try {
      if (typeof token !== "string" || token.length === 0 || token.length > 8192) {
        return { valid: false, error: "Invalid token" };
      }
      const parts = token.split(".");
      if (parts.length !== 3 || parts.some((part) => !/^[A-Za-z0-9_-]+$/.test(part))) {
        return { valid: false, error: "Malformed token" };
      }
      const [encodedHeader, encodedPayload, encodedSignature] = parts;
      const header = decodeBase64UrlJson(encodedHeader) as { alg?: unknown };
      if (!header || typeof header !== "object" || header.alg !== "HS256") {
        return { valid: false, error: "Unsupported token algorithm" };
      }
      const expected = crypto
        .createHmac("sha256", key)
        .update(`${encodedHeader}.${encodedPayload}`)
        .digest();
      const actual = Buffer.from(encodedSignature, "base64url");
      if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) {
        return { valid: false, error: "Invalid token signature" };
      }
      const payload = decodeBase64UrlJson(encodedPayload) as Record<string, unknown>;
      if (!payload || typeof payload !== "object") {
        return { valid: false, error: "Invalid token payload" };
      }
      if (typeof payload.sub !== "string" || !payload.sub.trim()) {
        return { valid: false, error: "Token subject is missing" };
      }
      if (typeof payload.iss !== "string" || !payload.iss.trim()) {
        return { valid: false, error: "Token issuer is missing" };
      }
      if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp)) {
        return { valid: false, error: "Token expiry is missing" };
      }
      const expiresAt = new Date(payload.exp * 1000);
      if (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()) {
        return { valid: false, error: "Token is expired" };
      }
      if (provider.clientId) {
        const aud = payload.aud;
        const audiences = Array.isArray(aud)
          ? aud.filter((value): value is string => typeof value === "string")
          : typeof aud === "string"
            ? [aud]
            : [];
        if (!audiences.includes(provider.clientId)) {
          return { valid: false, error: "Token audience mismatch" };
        }
      }
      return {
        valid: true,
        subject: payload.sub,
        issuer: payload.iss,
        expiresAt: expiresAt.toISOString(),
      };
    } catch {
      return { valid: false, error: "Token verification failed" };
    }
  };
}

/**
 * Durable append-only audit sink. Each batch is written as JSON Lines and fsynced.
 * Writes are serialized in-process so concurrent tool calls cannot interleave.
 */
export function createFileAuditSink(filePath: string): (events: AuditEvent[]) => Promise<void> {
  if (typeof filePath !== "string" || !filePath.trim()) {
    throw new Error("Audit log path is required");
  }
  const resolved = path.resolve(filePath);
  let chain: Promise<void> = Promise.resolve();

  const append = async (events: AuditEvent[]): Promise<void> => {
    if (events.length === 0) return;
    const payload = `${events.map((event) => JSON.stringify(event)).join("\n")}\n`;
    await fs.promises.mkdir(path.dirname(resolved), { recursive: true });
    const handle = await fs.promises.open(resolved, "a", 0o600);
    try {
      await handle.writeFile(payload, "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
  };

  return (events: AuditEvent[]): Promise<void> => {
    const next = chain.then(() => append(events));
    chain = next.catch(() => undefined);
    return next;
  };
}

function pickString(args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key];
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}

function resolveApprovalTarget(
  tool: ApprovalClass,
  args: Record<string, unknown>,
  workingDirectory: string,
): string | undefined {
  switch (tool) {
    case "terminal.execute":
      return pickString(args, "command");
    case "file.write":
    case "file.move":
    case "file.delete":
      return pickString(args, "target");
    default:
      return (
        pickString(args, "target") ??
        pickString(args, "command") ??
        pickString(args, "hostname") ??
        pickString(args, "remote") ??
        pickString(args, "branch") ??
        pickString(args, "name") ??
        pickString(args, "url") ??
        workingDirectory
      );
  }
}

function resolveApprovalArguments(
  tool: ApprovalClass,
  args: Record<string, unknown>,
): string[] | undefined {
  if (tool !== "terminal.execute") return [];
  const raw = args.arguments;
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || !raw.every((value) => typeof value === "string")) return undefined;
  return raw;
}

/**
 * Trusted authorization gate for MCPIntegration backed by ApprovalManager.
 * The gate requires an approval proof bound to the exact tool invocation and
 * atomically consumes the single-use approval before the handler can run.
 */
export function createApprovalAuthorizationGate(
  approvalManager: ApprovalManager,
  policyVersion?: string,
): MCPAuthorizationGate {
  return async (tool, args, context) => {
    const proof = context.authorization;
    if (
      !proof ||
      !proof.approvalId?.trim() ||
      !proof.nonce?.trim() ||
      !proof.taskId?.trim() ||
      !proof.projectId?.trim() ||
      !proof.agentSessionId?.trim()
    ) {
      return false;
    }
    const target = resolveApprovalTarget(tool, args, context.workingDirectory);
    if (!target) return false;
    const approvalArguments = resolveApprovalArguments(tool, args);
    if (approvalArguments === undefined) return false;
    const workingDirectory = pickString(args, "workingDirectory") ?? context.workingDirectory;
    const contentSha256 = pickString(args, "contentSha256");
    const expectedTargetState = pickString(args, "expectedTargetState");
    const binding: ApprovalConsumeBinding = {
      taskId: proof.taskId,
      projectId: proof.projectId,
      agentSessionId: proof.agentSessionId,
      operation: tool,
      target,
      arguments: approvalArguments,
      workingDirectory,
      ...(proof.decidedBy ? { decidedBy: proof.decidedBy } : {}),
      ...(contentSha256 ? { contentSha256 } : {}),
      ...(expectedTargetState ? { expectedTargetState } : {}),
      ...(policyVersion ? { policyVersion } : {}),
    };
    try {
      const result = await approvalManager.consumeApproval(proof.approvalId, proof.nonce, binding);
      return result.ok;
    } catch {
      return false;
    }
  };
}
