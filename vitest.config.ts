import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@\//, replacement: at("./") },
      // Next supplies this package itself when it bundles; outside Next it has to be pointed at.
      { find: /^server-only$/, replacement: at("./node_modules/next/dist/compiled/server-only/empty.js") },
    ],
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.{ts,tsx}"],
    globalSetup: ["tests/global-setup.ts"],
    setupFiles: ["tests/setup.ts"],
    // The first query in a file starts a database, which is slow when many files start at once.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
