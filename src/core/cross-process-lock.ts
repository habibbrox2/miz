import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export interface CrossProcessLockOptions {
  timeoutMs?: number;
  staleAfterMs?: number;
  now?: () => number;
  isProcessAlive?: (pid: number) => boolean;
}

function processIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ESRCH") return false;
    // EPERM and unknown errors are ambiguous, so never steal the lock.
    return true;
  }
}

/**
 * Synchronous cross-process lock based on exclusive file creation.
 * Ambiguous or malformed stale locks fail closed. PID reuse can cause a
 * conservative lock stall, never an unsafe second writer.
 */
export function withCrossProcessFileLock<T>(
  lockPath: string,
  fn: () => T,
  options: CrossProcessLockOptions = {},
): T {
  const timeoutMs = options.timeoutMs ?? 10_000;
  const staleAfterMs = options.staleAfterMs ?? 30_000;
  const now = options.now ?? Date.now;
  const isAlive = options.isProcessAlive ?? processIsAlive;
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });

  const token = randomUUID();
  const startedAt = now();
  let fd: number | undefined;

  while (fd === undefined) {
    try {
      fd = fs.openSync(lockPath, "wx", 0o600);
      try {
        fs.writeFileSync(
          fd,
          JSON.stringify({
            token,
            pid: process.pid,
            processStartedAt: new Date(now() - process.uptime() * 1000).toISOString(),
            createdAt: new Date(now()).toISOString(),
          }),
          "utf8",
        );
        fs.fsyncSync(fd);
      } catch (error) {
        fs.closeSync(fd);
        fd = undefined;
        try {
          const owner = JSON.parse(fs.readFileSync(lockPath, "utf8")) as { token?: string };
          if (owner.token === token) fs.unlinkSync(lockPath);
        } catch {
          // Leave unknown lock metadata for manual recovery.
        }
        throw error;
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      let stat: fs.Stats | undefined;
      try {
        stat = fs.statSync(lockPath);
      } catch (statError) {
        if ((statError as NodeJS.ErrnoException).code !== "ENOENT") throw statError;
      }
      if (stat && now() - stat.mtimeMs > staleAfterMs) {
        let owner: { pid?: number };
        try {
          owner = JSON.parse(fs.readFileSync(lockPath, "utf8")) as { pid?: number };
        } catch {
          throw new Error("Stale database lock metadata is corrupt; manual inspection is required");
        }
        if (owner.pid && !isAlive(owner.pid)) {
          try {
            fs.unlinkSync(lockPath);
          } catch (unlinkError) {
            if ((unlinkError as NodeJS.ErrnoException).code !== "ENOENT") throw unlinkError;
          }
        }
      }
      if (now() - startedAt >= timeoutMs) {
        throw new Error("Timed out waiting for the shared database lock");
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }

  try {
    return fn();
  } finally {
    try {
      fs.closeSync(fd);
    } catch {
      // The token check below is authoritative.
    }
    try {
      const owner = JSON.parse(fs.readFileSync(lockPath, "utf8")) as { token?: string };
      if (owner.token === token) fs.unlinkSync(lockPath);
    } catch {
      // Never remove a lock whose owner cannot be verified.
    }
  }
}
