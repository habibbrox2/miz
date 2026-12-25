/**
 * MIZ Multi-Provider Model Adapter Deployment.
 *
 * OpenCode CLI, Codex CLI, Claude Code CLI adapters with provider
 * fallback and failover.
 */

export type ProviderId = "opencode" | "codex" | "claude";

export interface ProviderAdapter {
  readonly id: ProviderId;
  readonly name: string;
  readonly available: boolean;
  invoke(prompt: string): Promise<string>;
}

export interface FailoverConfig {
  readonly primary: ProviderId;
  readonly fallbacks: ReadonlyArray<ProviderId>;
  readonly maxRetries: number;
  readonly retryDelayMs: number;
}

export class ModelAdapterDeployment {
  private adapters: Map<ProviderId, ProviderAdapter> = new Map();
  private failoverConfig?: FailoverConfig;

  registerAdapter(adapter: ProviderAdapter): void {
    this.adapters.set(adapter.id, adapter);
  }

  getAdapter(id: ProviderId): ProviderAdapter | undefined {
    return this.adapters.get(id);
  }

  listAdapters(): ProviderAdapter[] {
    return Array.from(this.adapters.values());
  }

  setFailoverConfig(config: FailoverConfig): void {
    if (!Number.isSafeInteger(config.maxRetries) || config.maxRetries < 1 || config.maxRetries > 10) {
      throw new Error("maxRetries must be an integer between 1 and 10");
    }
    if (!Number.isSafeInteger(config.retryDelayMs) || config.retryDelayMs < 0 || config.retryDelayMs > 60000) {
      throw new Error("retryDelayMs must be an integer between 0 and 60000");
    }
    if (new Set(config.fallbacks).size !== config.fallbacks.length || config.fallbacks.includes(config.primary)) {
      throw new Error("Fallback providers must be unique and must not repeat the primary provider");
    }
    this.failoverConfig = { ...config, fallbacks: [...config.fallbacks] };
  }

  getFailoverConfig(): FailoverConfig | undefined {
    return this.failoverConfig ? { ...this.failoverConfig, fallbacks: [...this.failoverConfig.fallbacks] } : undefined;
  }

  /** Invoke with failover. */
  async invokeWithFailover(prompt: string, preferred?: ProviderId): Promise<{ provider: ProviderId; result: string }> {
    if (typeof prompt !== "string" || !prompt.trim()) throw new Error("Prompt must be a non-empty string");
    const order: ProviderId[] = [];
    if (preferred) order.push(preferred);
    if (this.failoverConfig) {
      if (!order.includes(this.failoverConfig.primary)) order.push(this.failoverConfig.primary);
      for (const f of this.failoverConfig.fallbacks) {
        if (!order.includes(f)) order.push(f);
      }
    } else if (!preferred) {
      // Without an explicit failover policy, use only the first registered provider.
      const firstRegistered = this.adapters.keys().next().value as ProviderId | undefined;
      if (firstRegistered) order.push(firstRegistered);
    }

    let lastError: Error | null = null;
    for (const id of order) {
      const adapter = this.adapters.get(id);
      if (!adapter || !adapter.available) continue;
      for (let attempt = 0; attempt < (this.failoverConfig?.maxRetries ?? 1); attempt++) {
        try {
          const result = await adapter.invoke(prompt);
          return { provider: id, result };
        } catch (e: any) {
          lastError = e;
          if (this.failoverConfig?.retryDelayMs) {
            await new Promise((r) => setTimeout(r, this.failoverConfig!.retryDelayMs));
          }
        }
      }
    }
    throw lastError ?? new Error("No available provider");
  }

  /** Check if any adapter is available. */
  hasAvailableAdapter(): boolean {
    return Array.from(this.adapters.values()).some((a) => a.available);
  }
}

export default ModelAdapterDeployment;
