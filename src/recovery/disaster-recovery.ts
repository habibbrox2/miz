import crypto from "node:crypto";

/**
 * MIZ Disaster Recovery metadata registry. Actual backup storage and replication
 * require injected adapters; this class alone does not copy or persist backup bytes.
 *
 * MIZ Disaster Recovery and Backup Strategies.
 *
 * Automated backups, point-in-time recovery, cross-region redundancy,
 * backup validation and testing.
 */

export interface BackupRecord {
  readonly id: string;
  readonly createdAt: string;
  readonly label: string;
  readonly sizeBytes: number;
  readonly checksum: string;
  readonly region?: string;
  readonly verified: boolean;
}

export interface RecoveryPoint {
  readonly backupId: string;
  readonly timestamp: string;
  readonly description: string;
}

export type BackupVerifier = (backup: BackupRecord) => boolean;
export type BackupReplicator = (backup: BackupRecord, targetRegion: string) => boolean;

export class DisasterRecovery {
  private backups: Map<string, BackupRecord> = new Map();
  private recoveryPoints: RecoveryPoint[] = [];

  constructor(
    private readonly verifyChecksum?: BackupVerifier,
    private readonly replicateBackup?: BackupReplicator,
  ) {}

  /** Create a backup record. */
  createBackup(label: string, sizeBytes: number, checksum: string, region?: string): BackupRecord {
    if (!label.trim()) throw new Error("Backup label is required");
    if (!Number.isSafeInteger(sizeBytes) || sizeBytes <= 0) throw new Error("Backup size must be a positive safe integer");
    if (!/^sha256:[a-f0-9]{64}$/i.test(checksum)) throw new Error("Backup checksum must be a SHA-256 hex digest prefixed with sha256:");
    if (region !== undefined && !region.trim()) throw new Error("Backup region cannot be empty");
    const record: BackupRecord = {
      id: `backup-${crypto.randomUUID()}`,
      createdAt: new Date().toISOString(),
      label,
      sizeBytes,
      checksum,
      region,
      verified: false,
    };
    this.backups.set(record.id, record);
    return record;
  }

  /** Verify a backup using an injected checksum verifier; never self-attest. */
  verifyBackup(backupId: string): boolean {
    const backup = this.backups.get(backupId);
    if (!backup || !this.verifyChecksum) return false;
    let verified = false;
    try {
      verified = this.verifyChecksum(backup);
    } catch {
      verified = false;
    }
    if (!verified) return false;
    this.backups.set(backupId, { ...backup, verified: true });
    return true;
  }

  getBackup(id: string): BackupRecord | undefined {
    const backup = this.backups.get(id);
    return backup ? { ...backup } : undefined;
  }

  listBackups(region?: string): BackupRecord[] {
    const all = Array.from(this.backups.values(), (backup) => ({ ...backup }));
    if (region) return all.filter((b) => b.region === region);
    return all;
  }

  deleteBackup(id: string): boolean {
    return this.backups.delete(id);
  }

  /** Create a recovery point. */
  createRecoveryPoint(backupId: string, description: string): RecoveryPoint {
    const backup = this.backups.get(backupId);
    if (!backup || !backup.verified) throw new Error("Recovery points require a verified backup");
    if (!description.trim()) throw new Error("Recovery point description is required");
    const point: RecoveryPoint = {
      backupId,
      timestamp: new Date().toISOString(),
      description,
    };
    this.recoveryPoints.push(point);
    return point;
  }

  /** Get latest recovery point. */
  getLatestRecoveryPoint(): RecoveryPoint | undefined {
    return this.recoveryPoints[this.recoveryPoints.length - 1];
  }

  listRecoveryPoints(): RecoveryPoint[] {
    return [...this.recoveryPoints];
  }

  /** Validate backup integrity (size + checksum presence). */
  validateBackup(backupId: string): { valid: boolean; reason: string } {
    const b = this.backups.get(backupId);
    if (!b) return { valid: false, reason: "Backup not found" };
    if (!Number.isSafeInteger(b.sizeBytes) || b.sizeBytes <= 0) return { valid: false, reason: "Invalid size" };
    if (!/^sha256:[a-f0-9]{64}$/i.test(b.checksum)) return { valid: false, reason: "Invalid SHA-256 checksum" };
    if (!b.verified) return { valid: false, reason: "Backup not verified" };
    return { valid: true, reason: "Backup valid" };
  }

  /** Cross-region redundancy: copy backup to another region. */
  replicateToRegion(backupId: string, targetRegion: string): BackupRecord | null {
    const backup = this.backups.get(backupId);
    if (!backup || !backup.verified || !targetRegion.trim() || !this.replicateBackup) return null;
    try {
      if (!this.replicateBackup(backup, targetRegion)) return null;
      return this.createBackup(`${backup.label} (replica ${targetRegion})`, backup.sizeBytes, backup.checksum, targetRegion);
    } catch {
      return null;
    }
  }
}

export default DisasterRecovery;
