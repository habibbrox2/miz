import crypto from "node:crypto";

/**
 * MIZ Identity Provider Integration.
 *
 * SAML 2.0, OAuth 2.0, OpenID Connect support, federated identity
 * management, session management and token validation.
 */

export type IdentityProtocol = "saml2" | "oauth2" | "oidc";

export interface IdentityProviderConfig {
  readonly id: string;
  readonly name: string;
  readonly protocol: IdentityProtocol;
  readonly issuer: string;
  readonly clientId?: string;
  readonly clientSecret?: string;
  readonly authorizationEndpoint?: string;
  readonly tokenEndpoint?: string;
  readonly userInfoEndpoint?: string;
  readonly samlEntryPoint?: string;
  readonly samlCert?: string;
  readonly scopes?: ReadonlyArray<string>;
  readonly enabled: boolean;
}

export interface FederatedIdentity {
  readonly providerId: string;
  readonly subjectId: string;
  readonly email?: string;
  readonly displayName?: string;
  readonly groups?: ReadonlyArray<string>;
  readonly attributes?: Record<string, unknown>;
}

export interface TokenValidationResult {
  readonly valid: boolean;
  readonly subject?: string;
  readonly issuer?: string;
  readonly expiresAt?: string;
  readonly error?: string;
}

/** Inject a protocol-specific verifier that performs signature, issuer, audience and expiry checks. */
export type IdentityTokenVerifier = (provider: IdentityProviderConfig, token: string) => TokenValidationResult;

export interface SessionRecord {
  readonly sessionId: string;
  readonly subjectId: string;
  readonly providerId: string;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly revoked: boolean;
}

export class IdentityProvider {
  private providers: Map<string, IdentityProviderConfig> = new Map();
  private sessions: Map<string, SessionRecord> = new Map();

  constructor(private readonly tokenVerifier?: IdentityTokenVerifier) {}

  registerProvider(config: IdentityProviderConfig): void {
    if (!config.id?.trim() || !config.name?.trim() || !config.issuer?.trim()) throw new Error("Provider id, name and issuer are required");
    if (this.providers.has(config.id)) throw new Error(`Provider already registered: ${config.id}`);
    this.providers.set(config.id, { ...config, scopes: config.scopes ? [...config.scopes] : undefined });
  }

  getProvider(id: string): Omit<IdentityProviderConfig, "clientSecret"> | undefined {
    const provider = this.providers.get(id);
    if (!provider) return undefined;
    const { clientSecret: _secret, ...publicConfig } = provider;
    return publicConfig;
  }

  listProviders(): Array<Omit<IdentityProviderConfig, "clientSecret">> {
    return Array.from(this.providers.values(), ({ clientSecret: _secret, ...publicConfig }) => publicConfig);
  }

  removeProvider(id: string): boolean {
    const removed = this.providers.delete(id);
    if (removed) {
      for (const [sessionId, session] of this.sessions) {
        if (session.providerId === id) this.sessions.set(sessionId, { ...session, revoked: true });
      }
    }
    return removed;
  }

  /** Build authorization URL for OAuth/OIDC. */
  getAuthorizationUrl(providerId: string, state: string, redirectUri: string): string | null {
    const p = this.providers.get(providerId);
    if (!p?.enabled || !p.authorizationEndpoint || !p.clientId || state.length < 16) return null;
    try {
      const authEndpoint = new URL(p.authorizationEndpoint);
      const redirect = new URL(redirectUri);
      const redirectAllowed = redirect.protocol === "https:" || (redirect.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(redirect.hostname));
      if (authEndpoint.protocol !== "https:" || !redirectAllowed) return null;
    } catch {
      return null;
    }
    const params = new URLSearchParams({
      client_id: p.clientId ?? "",
      redirect_uri: redirectUri,
      response_type: "code",
      scope: (p.scopes ?? []).join(" "),
      state,
    });
    return `${p.authorizationEndpoint}?${params.toString()}`;
  }

  /**
   * Token validation is intentionally fail-closed until a protocol-specific
   * cryptographic verifier (JWKS/signature/issuer/audience/expiry) is configured.
   * A non-empty token is never evidence of authentication.
   */
  validateToken(providerId: string, token: string): TokenValidationResult {
    const provider = this.providers.get(providerId);
    if (!provider) return { valid: false, error: "Unknown provider" };
    if (!provider.enabled) return { valid: false, error: "Provider is disabled" };
    if (!token || token.trim().length === 0) return { valid: false, error: "Empty token" };
    if (!this.tokenVerifier) return { valid: false, error: "Cryptographic token verification is not configured" };
    try {
      const result = this.tokenVerifier(provider, token);
      if (!result.valid) return result;
      if (!result.subject?.trim()) return { valid: false, error: "Verified token has no subject" };
      if (result.issuer !== provider.issuer) return { valid: false, error: "Token issuer mismatch" };
      const expiry = result.expiresAt ? Date.parse(result.expiresAt) : NaN;
      if (!Number.isFinite(expiry) || expiry <= Date.now()) return { valid: false, error: "Token expiry is missing, invalid or expired" };
      return result;
    } catch {
      return { valid: false, error: "Token verifier failed" };
    }
  }

  /** Create a session only for a known provider and a bounded positive TTL. */
  createSession(subjectId: string, providerId: string, ttlMs: number, token: string): SessionRecord {
    if (!subjectId.trim()) throw new Error("Subject ID is required");
    const validation = this.validateToken(providerId, token);
    if (!validation.valid || validation.subject !== subjectId) throw new Error(validation.error ?? "Token subject mismatch");
    if (!Number.isSafeInteger(ttlMs) || ttlMs <= 0 || ttlMs > 30 * 24 * 60 * 60 * 1000) {
      throw new Error("Session TTL must be a positive safe integer no greater than 30 days");
    }
    const now = new Date();
    const record: SessionRecord = {
      sessionId: `sess-${crypto.randomUUID()}`,
      subjectId,
      providerId,
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + ttlMs).toISOString(),
      revoked: false,
    };
    this.sessions.set(record.sessionId, record);
    return record;
  }

  /** Get session. */
  getSession(sessionId: string): SessionRecord | undefined {
    const session = this.sessions.get(sessionId);
    return session ? { ...session } : undefined;
  }

  /** Revoke session. */
  revokeSession(sessionId: string): boolean {
    const s = this.sessions.get(sessionId);
    if (!s) return false;
    (s as { revoked: boolean }).revoked = true;
    return true;
  }

  /** Validate session (not expired, not revoked). */
  validateSession(sessionId: string, now: Date = new Date()): boolean {
    const s = this.sessions.get(sessionId);
    if (!s || !Number.isFinite(now.getTime())) return false;
    if (s.revoked || !this.providers.get(s.providerId)?.enabled) return false;
    const expiresAt = Date.parse(s.expiresAt);
    if (!Number.isFinite(expiresAt) || expiresAt <= now.getTime()) return false;
    return true;
  }

  /** Map federated identity to local subject. */
  mapIdentity(identity: FederatedIdentity): string {
    return `${identity.providerId}:${identity.subjectId}`;
  }
}

export default IdentityProvider;
