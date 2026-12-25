import crypto from "node:crypto";

/**
 * MIZ MCP Broker Integration.
 *
 * Real-time policy evaluation through MCP brokers, gateway integration,
 * protocol version compatibility, correlation ID tracking.
 */

export type ProtocolVersion = "1.0" | "1.1" | "1.2";

export interface BrokerMessage {
  readonly correlationId: string;
  readonly protocolVersion: ProtocolVersion;
  readonly operation: string;
  readonly target: string;
  readonly timestamp: string;
  readonly payload?: unknown;
}

export interface BrokerEvaluationResult {
  readonly correlationId: string;
  readonly decision: "ALLOW" | "DENY";
  readonly reason: string;
  readonly evaluatedAt: string;
  readonly protocolVersion: ProtocolVersion;
}

export interface MCPBrokerGateway {
  evaluate(message: BrokerMessage): Promise<BrokerEvaluationResult>;
  healthCheck(): Promise<boolean>;
}

export class BrokerIntegration {
  private gateways: Map<string, MCPBrokerGateway> = new Map();
  private correlationCounter = 0;
  private defaultVersion: ProtocolVersion = "1.0";

  registerGateway(name: string, gateway: MCPBrokerGateway): void {
    if (!name.trim()) throw new Error("Gateway name is required");
    if (this.gateways.has(name)) throw new Error(`Gateway already registered: ${name}`);
    this.gateways.set(name, gateway);
  }

  removeGateway(name: string): boolean {
    return this.gateways.delete(name);
  }

  listGateways(): string[] {
    return Array.from(this.gateways.keys());
  }

  /** Generate a correlation ID. */
  generateCorrelationId(): string {
    this.correlationCounter++;
    return `corr-${crypto.randomUUID()}`;
  }

  /** Evaluate an operation through a named gateway. */
  async evaluateThrough(
    gatewayName: string,
    operation: string,
    target: string,
    protocolVersion?: ProtocolVersion,
  ): Promise<BrokerEvaluationResult> {
    if (!gatewayName.trim() || !operation.trim() || !target.trim()) {
      return { correlationId: this.generateCorrelationId(), decision: "DENY", reason: "Gateway name, operation and target are required", evaluatedAt: new Date().toISOString(), protocolVersion: protocolVersion ?? this.defaultVersion };
    }
    const gateway = this.gateways.get(gatewayName);
    if (!gateway) {
      return {
        correlationId: this.generateCorrelationId(),
        decision: "DENY",
        reason: `Unknown gateway: ${gatewayName}`,
        evaluatedAt: new Date().toISOString(),
        protocolVersion: protocolVersion ?? this.defaultVersion,
      };
    }
    const version = protocolVersion ?? this.defaultVersion;
    if (!this.isVersionCompatible(version)) {
      return {
        correlationId: this.generateCorrelationId(),
        decision: "DENY",
        reason: `Incompatible protocol version: ${version}`,
        evaluatedAt: new Date().toISOString(),
        protocolVersion: version,
      };
    }
    const message: BrokerMessage = {
      correlationId: this.generateCorrelationId(),
      protocolVersion: version,
      operation,
      target,
      timestamp: new Date().toISOString(),
    };
    try {
      const response = await gateway.evaluate(message);
      if (
        !response ||
        response.correlationId !== message.correlationId ||
        response.protocolVersion !== version ||
        (response.decision !== "ALLOW" && response.decision !== "DENY") ||
        typeof response.reason !== "string" ||
        !Number.isFinite(Date.parse(response.evaluatedAt))
      ) {
        return { correlationId: message.correlationId, decision: "DENY", reason: "Gateway returned an invalid or mismatched evaluation response", evaluatedAt: new Date().toISOString(), protocolVersion: version };
      }
      return { ...response, correlationId: message.correlationId, decision: response.decision };
    } catch (e: unknown) {
      return {
        correlationId: message.correlationId,
        decision: "DENY",
        reason: `Gateway error: ${e instanceof Error ? e.message : "unknown"}`,
        evaluatedAt: new Date().toISOString(),
        protocolVersion: version,
      };
    }
  }

  /** Check protocol version compatibility. */
  isVersionCompatible(version: ProtocolVersion): boolean {
    return version === "1.0" || version === "1.1" || version === "1.2";
  }

  /** Health check all gateways. */
  async healthCheckAll(): Promise<Record<string, boolean>> {
    const result: Record<string, boolean> = {};
    for (const [name, gw] of this.gateways) {
      try {
        result[name] = await gw.healthCheck();
      } catch {
        result[name] = false;
      }
    }
    return result;
  }

  setDefaultVersion(version: ProtocolVersion): void {
    if (!this.isVersionCompatible(version)) throw new Error(`Unsupported protocol version: ${version}`);
    this.defaultVersion = version;
  }

  getDefaultVersion(): ProtocolVersion {
    return this.defaultVersion;
  }
}

export default BrokerIntegration;
