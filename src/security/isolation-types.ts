/**
 * SpecWeft isolation types.
 *
 * Shared types for the Windows isolation capability probe and the eventual
 * execution-boundary prototype (Phase 6).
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
