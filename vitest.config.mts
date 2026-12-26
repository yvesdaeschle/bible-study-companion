import { defineConfig } from "vitest/config";
import { resolve } from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      // Obsidian's real module cannot be loaded in Vitest. The stand-in in
      // tests/__tests__/support/ imitates only what the adapters touch — which
      // is what makes views/ and indexers/ testable at all. src/core/ and
      // src/data/ never import it; architecture.test.ts guards that.
      obsidian: resolve(import.meta.dirname, "tests/__tests__/support/obsidian-stub.ts"),
    },
  },
  test: {
    environment: "node",
    globalSetup: ["tests/globalSetup.ts"],
    include: ["tests/**/*.test.ts"],
    // What failed, not 2,000 green lines; a test's console output only when it fails.
    reporters: "default",
    silent: "passed-only",
    // The suites that read all 1189 chapters run in parallel with everything
    // else; a slow moment on the machine is no failure.
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
