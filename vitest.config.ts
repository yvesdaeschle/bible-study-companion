import { defineConfig } from "vitest/config";
import { resolve } from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      // Obsidians echtes Modul lässt sich in Vitest nicht laden. Der Ersatz
      // in tests/__tests__/support/ bildet nur nach, was die Adapter anfassen —
      // damit sind views/ und indexers/ überhaupt prüfbar. src/core/ und
      // src/data/ importieren ihn nie; darüber wacht architecture.test.ts.
      obsidian: resolve(__dirname, "tests/__tests__/support/obsidian-stub.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // Der Vault-Integritätstest darf laut/deutlich sein, wenn er läuft.
    reporters: "verbose",
  },
});
