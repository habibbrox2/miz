/** Test-only stand-in; production OpenCode injects this package at runtime. */
export const Plugin = {
  define<T>(definition: T): T {
    return definition;
  },
};
