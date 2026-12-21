/**
 * OpenCode injects @opencode/plugin into the plugin runtime.
 * This minimal declaration keeps Made in Zinjira's source type-checkable without
 * adding a runtime dependency or mutating the user's shared node_modules.
 */
declare module "@opencode/plugin" {
  export const Plugin: {
    define<T>(definition: T): T;
  };
}

declare module "@opencode/plugin/promise/plugin" {
  export interface Context {
    readonly location: {
      readonly directory?: string;
      readonly project?: { readonly id?: string };
    };
    readonly session: {
      hook(name: string, callback: (event: any) => Promise<void> | void): Promise<{ dispose(): void }>;
      prompt(input: { sessionID: string; text: string }): Promise<unknown>;
    };
    readonly permission: {
      hook(name: string, callback: (event: any) => Promise<void> | void): Promise<{ dispose(): void }>;
    };
    readonly event: {
      subscribe(options?: {
        types?: readonly string[];
        signal?: AbortSignal;
      }): AsyncIterable<{ type: string; data?: { sessionID?: string } }>;
    };
  }
}
