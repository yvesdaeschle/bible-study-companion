import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    // Der Vault-Integritätstest darf laut/deutlich sein, wenn er läuft.
    reporters: "verbose",
  },
});
