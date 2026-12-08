/**
 * SpecWeft MCP integration types.
 */

export interface ToolHandlerResult {
  readonly ok: boolean;
  readonly data?: unknown;
  readonly error?: string;
}
