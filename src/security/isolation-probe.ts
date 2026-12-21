/**
 * Made in Zinjira Windows isolation capability probe.
 *
 * Read-only capability detection per docs/specifications/complete-mvp-implementation-master-instruction.md §6.E (§400-408)
 * and docs/architecture/windows-execution-boundary.md (§33-43).
 *
 * This probe does NOT:
 * - Enable Windows Sandbox, Hyper-V, Virtual Machine Platform, or Windows Hypervisor Platform
 * - Change BIOS virtualization settings
 * - Create accounts or modify ACLs
 * - Write to protected project roots
 *
 * It reports the selected host-native execution mode and runs read-only checks
 * about optional OS capabilities. Those capabilities are informational only and
 * do not alter or select the active execution mode.
 */

import { execFileSync } from "node:child_process";
/** Result of a single capability check. */
export interface CapabilityCheck {
  readonly name: string;
  readonly available: boolean;
  readonly detail: string;
  readonly evidence: string; // command or observation
}

/** Overall probe result. */
export interface IsolationProbeResult {
  readonly host: {
    readonly os: string;
    readonly arch: string;
    readonly username: string;
    readonly isAdmin: boolean;
    readonly integrityLevel?: string;
  };
  readonly checks: CapabilityCheck[];
  readonly summary: {
    readonly total: number;
    readonly available: number;
    readonly denied: number;
  };
  /** Active execution mode; OS isolation capabilities are diagnostic only. */
  readonly recommendation: "host-native";
  readonly reason: string;
}

/**
 * Run a read-only command and return its trimmed stdout, or null on failure.
 */
function tryCmd(command: string, args: ReadonlyArray<string>): string | null {
  try {
    return execFileSync(command, args, {
      encoding: "utf-8",
      timeout: 5000,
      windowsHide: true,
    }).trim();
  } catch {
    return null;
  }
}

/** Detect whether the current process has an active (enabled, not deny-only) administrator token. */
function detectAdmin(): boolean {
  const out = tryCmd("whoami", ["/groups"]);
  if (!out) return false;
  const line = out.split(/\r?\n/).find((l) => /\bS-1-5-32-544\b/.test(l));
  if (!line) return false;
  return !/deny only/i.test(line);
}

/** Detect the current integrity level (read-only via whoami /groups). */
function detectIntegrityLevel(): string | undefined {
  const out = tryCmd("whoami", ["/groups"]);
  if (!out) return undefined;
  const m = out.match(/\b(Mandatory Label\\[^\n]+)/);
  return m ? m[1].trim() : undefined;
}

/** Check whether icacls is available for read-only ACL inspection. */
function checkIcacls(): CapabilityCheck {
  const out = tryCmd("icacls", ["/?"]);
  return {
    name: "icacls ACL inspection",
    available: !!out,
    detail: out ? "icacls available for read-only ACL inspection" : "icacls not found",
    evidence: out ? "icacls /? returned output" : "icacls /? failed",
  };
}

/** Check whether accesschk.exe (Sysinternals) is available for effective-access checks. */
function checkAccessChk(): CapabilityCheck {
  const out = tryCmd("where", ["accesschk.exe"]);
  return {
    name: "accesschk effective-access check",
    available: !!out,
    detail: out ? "accesschk.exe found on PATH" : "accesschk.exe not found",
    evidence: out ? `where accesschk.exe: ${out}` : "where accesschk.exe failed",
  };
}

/** Check whether the current user can query process integrity (read-only). */
function checkIntegrityQuery(): CapabilityCheck {
  const il = detectIntegrityLevel();
  return {
    name: "integrity level query",
    available: !!il,
    detail: il ? `Integrity level detectable: ${il}` : "Integrity level not detectable",
    evidence: il ?? "whoami /groups returned no integrity label",
  };
}

/** Check whether the host is an administrator context (needed for restricted tokens). */
function checkAdminContext(): CapabilityCheck {
  const isAdmin = detectAdmin();
  return {
    name: "administrator context",
    available: isAdmin,
    detail: isAdmin
      ? "Running as administrator (restricted token creation possible)"
      : "Not administrator (restricted token creation likely unavailable)",
    evidence: isAdmin ? "whoami /groups contains S-1-5-32-544" : "whoami /groups lacks S-1-5-32-544",
  };
}

/** Report the selected host-native execution mode without probing or starting a runner. */
function checkHostNativeExecution(): CapabilityCheck {
  return {
    name: "Host-native command execution",
    available: true,
    detail: "Enabled: commands run directly under the current user's OS permissions; no separate sandbox or Job Object runner is started",
    evidence: `process.platform=${process.platform}; executionMode=host-native`,
  };
}

/** Check whether NTFS is the file system (needed for ACL-based isolation). */
function checkNtfs(): CapabilityCheck {
  const out = tryCmd("fsutil", ["fsinfo", "volumeinfo", "F:"]);
  const isNtfs = !!out && /File System Name\s*:\s*NTFS/i.test(out);
  return {
    name: "NTFS file system",
    available: isNtfs,
    detail: isNtfs ? "F: volume is NTFS (ACL-based isolation possible)" : "F: not NTFS or fsutil unavailable",
    evidence: out ? "fsutil fsinfo volumeinfo F: returned NTFS" : "fsutil failed or not NTFS",
  };
}

/** Check whether symlink/junction creation is possible (to model escape paths). */
function checkSymlinkCapability(): CapabilityCheck {
  // Read-only: we don't actually create links; we just check if the OS supports them
  // by checking the Windows version (symlinks supported since Vista with privileges).
  const isWindows = process.platform === "win32";
  return {
    name: "symlink/junction support",
    available: isWindows,
    detail: isWindows
      ? "Windows supports symlinks/junctions (reparse-point escape paths must be defended against)"
      : "Not Windows",
    evidence: `process.platform=${process.platform}`,
  };
}

/** Run the full read-only isolation capability probe. */
export function probeIsolation(): IsolationProbeResult {
  const checks: CapabilityCheck[] = [
    checkHostNativeExecution(),
    checkIcacls(),
    checkAccessChk(),
    checkIntegrityQuery(),
    checkAdminContext(),
    checkNtfs(),
    checkSymlinkCapability(),
  ];

  const available = checks.filter((c) => c.available).length;
  const denied = checks.length - available;
  const isAdmin = detectAdmin();
  const recommendation: IsolationProbeResult["recommendation"] = "host-native";
  const reason =
    "Host-native mode is selected. OS isolation checks are informational only; commands inherit the current user's permissions and no separate sandbox, VM, restricted token, or Job Object runner is used.";

  return {
    host: {
      os: process.platform,
      arch: process.arch,
      username: tryCmd("whoami", []) ?? "unknown",
      isAdmin,
      integrityLevel: detectIntegrityLevel(),
    },
    checks,
    summary: { total: checks.length, available, denied },
    recommendation,
    reason,
  };
}
