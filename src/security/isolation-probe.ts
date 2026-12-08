/**
 * SpecWeft Windows isolation capability probe.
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
 * It only runs read-only commands to report what OS-level isolation is achievable
 * on the current host. Results inform the Phase 6 prototype decision gate.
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
  readonly recommendation:
    | "restricted-token-acl"
    | "job-object-only"
    | "vm-sandbox"
    | "unsupported";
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

/** Detect whether the current user is an administrator (read-only via whoami /groups). */
function detectAdmin(): boolean {
  const out = tryCmd("whoami", ["/groups"]);
  if (!out) return false;
  return /\bS-1-5-32-544\b/.test(out); // BUILTIN\Administrators SID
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

/** Check whether Windows Job Objects are usable (process lifecycle control). */
function checkJobObjects(): CapabilityCheck {
  // Job Objects are a Win32 API; pure JS cannot call them directly without a native addon.
  // We can only report that they're a Windows feature available on Win10.
  const isWindows = process.platform === "win32";
  return {
    name: "Windows Job Objects",
    available: isWindows,
    detail: isWindows
      ? "Job Objects available on Windows (process lifecycle/resource control; not filesystem isolation)"
      : "Not Windows",
    evidence: `process.platform=${process.platform}`,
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
    checkIcacls(),
    checkAccessChk(),
    checkIntegrityQuery(),
    checkAdminContext(),
    checkJobObjects(),
    checkNtfs(),
    checkSymlinkCapability(),
  ];

  const available = checks.filter((c) => c.available).length;
  const denied = checks.length - available;
  const isAdmin = detectAdmin();

  let recommendation: IsolationProbeResult["recommendation"];
  let reason: string;

  if (isAdmin && checks.find((c) => c.name === "icacls ACL inspection")?.available) {
    recommendation = "restricted-token-acl";
    reason =
      "Administrator context with icacls available: restricted token + NTFS ACL prototype is the strongest practical option without Sandbox/Hyper-V.";
  } else if (checks.find((c) => c.name === "Windows Job Objects")?.available) {
    recommendation = "job-object-only";
    reason =
      "Job Objects available but no admin/ACL tooling: Job Objects provide process lifecycle control only, not filesystem isolation. Do not run untrusted agents with write access.";
  } else {
    recommendation = "unsupported";
    reason =
      "No OS-level isolation primitives detectable. Do not enable agent write/terminal access on this host.";
  }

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
