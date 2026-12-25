/**
 * MIZ Performance Optimization and Scalability.
 *
 * Connection pooling, caching strategies, horizontal scaling patterns,
 * load testing and performance benchmarks.
 */

export interface BenchmarkResult {
  readonly name: string;
  readonly iterations: number;
  readonly totalMs: number;
  readonly avgMs: number;
  readonly minMs: number;
  readonly maxMs: number;
  readonly opsPerSec: number;
}

export interface PoolConfig {
  readonly minSize: number;
  readonly maxSize: number;
  readonly acquireTimeoutMs: number;
  readonly idleTimeoutMs: number;
}

export class ConnectionPool<T> {
  private available: T[] = [];
  private inUse = new Set<T>();
  private factory: () => T;
  private config: PoolConfig;
  private created = 0;

  constructor(factory: () => T, config: Partial<PoolConfig> = {}) {
    this.factory = factory;
    this.config = {
      minSize: config.minSize ?? 1,
      maxSize: config.maxSize ?? 10,
      acquireTimeoutMs: config.acquireTimeoutMs ?? 5000,
      idleTimeoutMs: config.idleTimeoutMs ?? 30000,
    };
    if (!Number.isSafeInteger(this.config.minSize) || !Number.isSafeInteger(this.config.maxSize) || this.config.minSize < 0 || this.config.maxSize < 1 || this.config.minSize > this.config.maxSize) throw new Error("Pool sizes must be valid integers with 0 <= minSize <= maxSize");
    if (!Number.isSafeInteger(this.config.acquireTimeoutMs) || this.config.acquireTimeoutMs < 0 || !Number.isSafeInteger(this.config.idleTimeoutMs) || this.config.idleTimeoutMs < 0) throw new Error("Pool timeout values must be non-negative integers");
    // Pre-warm
    for (let i = 0; i < this.config.minSize; i++) {
      this.available.push(this.factory());
      this.created++;
    }
  }

  acquire(): T {
    if (this.available.length > 0) {
      const conn = this.available.pop()!;
      this.inUse.add(conn);
      return conn;
    }
    if (this.created < this.config.maxSize) {
      const conn = this.factory();
      this.created++;
      this.inUse.add(conn);
      return conn;
    }
    throw new Error("Pool exhausted");
  }

  release(conn: T): void {
    if (this.inUse.has(conn)) {
      this.inUse.delete(conn);
      this.available.push(conn);
    }
  }

  size(): number {
    return this.created;
  }

  availableCount(): number {
    return this.available.length;
  }

  inUseCount(): number {
    return this.inUse.size;
  }
}

export class PerformanceBenchmarks {
  /** Run a benchmark. */
  static async run(name: string, fn: () => void | Promise<void>, iterations = 1000): Promise<BenchmarkResult> {
    if (!name.trim() || typeof fn !== "function") throw new Error("Benchmark name and function are required");
    if (!Number.isSafeInteger(iterations) || iterations < 1 || iterations > 1_000_000) throw new Error("iterations must be an integer between 1 and 1000000");
    const times: number[] = [];
    for (let i = 0; i < iterations; i++) {
      const start = performance.now();
      await fn();
      times.push(performance.now() - start);
    }
    const totalMs = times.reduce((a, b) => a + b, 0);
    const avgMs = totalMs / iterations;
    const minMs = Math.min(...times);
    const maxMs = Math.max(...times);
    const opsPerSec = 1000 / avgMs;
    return { name, iterations, totalMs, avgMs, minMs, maxMs, opsPerSec };
  }

  /** Simple LRU cache. */
  static createCache<K, V>(maxSize: number): Map<K, V> & { getOrSet: (key: K, factory: () => V) => V } {
    if (!Number.isSafeInteger(maxSize) || maxSize < 1) throw new Error("maxSize must be a positive safe integer");
    const cache = new Map<K, V>();
    const originalGet = cache.get.bind(cache);
    cache.get = (key: K): V | undefined => {
      if (!cache.has(key)) return undefined;
      const value = originalGet(key);
      cache.delete(key);
      cache.set(key, value as V);
      return value;
    };
    const extended = cache as Map<K, V> & { getOrSet: (key: K, factory: () => V) => V };
    extended.getOrSet = (key: K, factory: () => V): V => {
      if (cache.has(key)) return cache.get(key)!;
      if (cache.size >= maxSize) {
        const firstKey = cache.keys().next().value as K;
        cache.delete(firstKey);
      }
      const val = factory();
      cache.set(key, val);
      return val;
    };
    return extended;
  }
}

export default PerformanceBenchmarks;
