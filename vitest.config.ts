import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: {
    alias: {
      "@opencode/plugin": fileURLToPath(new URL("./tests/stubs/opencode-plugin.ts", import.meta.url)),
    },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    exclude: ["node_modules", "dist", ".pnpm-store"],
  },
});
