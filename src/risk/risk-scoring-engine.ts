/**
 * MIZ Advanced Risk Scoring Engine.
 *
 * Real-time risk assessment, adaptive risk thresholds, risk history
 * and trend analysis. Optional ML model integration.
 */

export type RiskLevel = "low" | "medium" | "high" | "critical";

export interface RiskFactors {
  readonly operation: string;
  readonly targetSensitivity: number; // 0-100
  readonly agentTrust: number; // 0-100
  readonly timeOfDay: number; // 0-100 (higher = riskier time)
  readonly frequency: number; // 0-100 (recent operation frequency)
  readonly anomalyScore: number; // 0-100
}

export interface RiskAssessment {
  readonly score: number; // 0-100
  readonly level: RiskLevel;
  readonly factors: RiskFactors;
  readonly threshold: number;
  readonly adaptiveThreshold: number;
  readonly timestamp: string;
}

export interface RiskThresholdConfig {
  readonly baseThreshold: number;
  readonly adaptiveEnabled: boolean;
  readonly adaptationRate: number; // 0-1
  readonly minThreshold: number;
  readonly maxThreshold: number;
}

export interface RiskHistoryEntry {
  readonly timestamp: string;
  readonly score: number;
  readonly level: RiskLevel;
  readonly operation: string;
}

export class RiskScoringEngine {
  private history: RiskHistoryEntry[] = [];
  private thresholdConfig: RiskThresholdConfig;
  private currentThreshold: number;
  private maxHistory: number;

  constructor(config?: Partial<RiskThresholdConfig>, maxHistory = 10000) {
    this.thresholdConfig = {
      baseThreshold: config?.baseThreshold ?? 50,
      adaptiveEnabled: config?.adaptiveEnabled ?? true,
      adaptationRate: config?.adaptationRate ?? 0.1,
      minThreshold: config?.minThreshold ?? 20,
      maxThreshold: config?.maxThreshold ?? 90,
    };
    const { baseThreshold, adaptationRate, minThreshold, maxThreshold } = this.thresholdConfig;
    if (![baseThreshold, adaptationRate, minThreshold, maxThreshold].every(Number.isFinite) || baseThreshold < 0 || baseThreshold > 100 || minThreshold < 0 || maxThreshold > 100 || minThreshold > maxThreshold || baseThreshold < minThreshold || baseThreshold > maxThreshold || adaptationRate < 0 || adaptationRate > 1) {
      throw new Error("Invalid risk threshold configuration");
    }
    if (!Number.isSafeInteger(maxHistory) || maxHistory < 1 || maxHistory > 1_000_000) throw new Error("maxHistory must be an integer between 1 and 1000000");
    this.currentThreshold = this.thresholdConfig.baseThreshold;
    this.maxHistory = maxHistory;
  }

  /** Compute risk score from factors. */
  assess(factors: RiskFactors): RiskAssessment {
    if (!factors.operation?.trim()) throw new Error("Risk operation is required");
    const factorValues = [factors.targetSensitivity, factors.agentTrust, factors.timeOfDay, factors.frequency, factors.anomalyScore];
    if (!factorValues.every((value) => Number.isFinite(value) && value >= 0 && value <= 100)) {
      throw new Error("Risk factors must be finite numbers between 0 and 100");
    }
    // Weighted sum of factors
    const weights = {
      targetSensitivity: 0.3,
      agentTrust: -0.2, // higher trust lowers risk
      timeOfDay: 0.15,
      frequency: 0.2,
      anomalyScore: 0.35,
    };
    let score =
      factors.targetSensitivity * weights.targetSensitivity +
      (100 - factors.agentTrust) * Math.abs(weights.agentTrust) +
      factors.timeOfDay * weights.timeOfDay +
      factors.frequency * weights.frequency +
      factors.anomalyScore * weights.anomalyScore;
    score = Math.max(0, Math.min(100, score));

    const level = this.scoreToLevel(score);
    const adaptiveThreshold = this.computeAdaptiveThreshold();

    const assessment: RiskAssessment = {
      score: Math.round(score * 100) / 100,
      level,
      factors,
      threshold: this.thresholdConfig.baseThreshold,
      adaptiveThreshold,
      timestamp: new Date().toISOString(),
    };

    // Record history
    this.history.push({ timestamp: assessment.timestamp, score: assessment.score, level, operation: factors.operation });
    if (this.history.length > this.maxHistory) {
      this.history.splice(0, this.history.length - this.maxHistory);
    }

    // Adapt threshold
    if (this.thresholdConfig.adaptiveEnabled) {
      this.adaptThreshold(score);
    }

    return assessment;
  }

  /** Check if an assessment exceeds threshold. */
  isHighRisk(assessment: RiskAssessment, useAdaptive = true): boolean {
    const threshold = useAdaptive ? assessment.adaptiveThreshold : assessment.threshold;
    return assessment.score >= threshold;
  }

  /** Get risk history. */
  getHistory(limit?: number): RiskHistoryEntry[] {
    if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1)) throw new Error("History limit must be a positive integer");
    if (limit !== undefined) return this.history.slice(-limit);
    return [...this.history];
  }

  /** Get trend (average score over last N). */
  getTrend(windowSize = 10): { average: number; direction: "up" | "down" | "stable" } {
    if (!Number.isSafeInteger(windowSize) || windowSize < 1) throw new Error("windowSize must be a positive integer");
    if (this.history.length < 2) return { average: 0, direction: "stable" };
    const recent = this.history.slice(-windowSize);
    const avg = recent.reduce((s, e) => s + e.score, 0) / recent.length;
    const half = Math.floor(recent.length / 2);
    const firstAvg = recent.slice(0, half).reduce((s, e) => s + e.score, 0) / (half || 1);
    const secondAvg = recent.slice(half).reduce((s, e) => s + e.score, 0) / (recent.length - half || 1);
    const diff = secondAvg - firstAvg;
    const direction = diff > 5 ? "up" : diff < -5 ? "down" : "stable";
    return { average: Math.round(avg * 100) / 100, direction };
  }

  /** Reset threshold to base. */
  resetThreshold(): void {
    this.currentThreshold = this.thresholdConfig.baseThreshold;
  }

  /** Get current threshold. */
  getCurrentThreshold(): number {
    return this.currentThreshold;
  }

  private scoreToLevel(score: number): RiskLevel {
    if (score >= 80) return "critical";
    if (score >= 60) return "high";
    if (score >= 35) return "medium";
    return "low";
  }

  private computeAdaptiveThreshold(): number {
    return this.currentThreshold;
  }

  private adaptThreshold(score: number): void {
    // Move threshold toward score slightly
    const rate = this.thresholdConfig.adaptationRate;
    this.currentThreshold = this.currentThreshold + (score - this.currentThreshold) * rate * 0.1;
    this.currentThreshold = Math.max(this.thresholdConfig.minThreshold, Math.min(this.thresholdConfig.maxThreshold, this.currentThreshold));
  }

  /** Clear history. */
  clearHistory(): void {
    this.history = [];
  }
}

export default RiskScoringEngine;
