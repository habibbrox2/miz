/**
 * Made in Zinjira isolation types.
 *
 * Legacy capability labels retained for optional future OS-isolated backends.
 * The active Made in Zinjira execution mode is host-native and does not use these boundaries.
 */

export type IsolationCapability =
  | "restricted-token-acl"
  | "job-object-only"
  | "vm-sandbox"
  | "unsupported";

export interface IsolationProbeConfig {
  readonly hostVolume: string;
  readonly checkSymlinks: boolean;
  readonly checkAdmin: boolean;
}

export const DEFAULT_ISOLATION_PROBE_CONFIG: IsolationProbeConfig = {
  hostVolume: "F:",
  checkSymlinks: true,
  checkAdmin: true,
};
