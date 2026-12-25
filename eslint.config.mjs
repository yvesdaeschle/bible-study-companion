import { defineConfig, globalIgnores } from "eslint/config";
import obsidianmd from "eslint-plugin-obsidianmd";

export default defineConfig([
  globalIgnores([
    "node_modules",
    "dist",
    "releases",
    ".claude",
    ".impeccable",
    "assets",
    "docs",
    "examples",
    "scripts",
    "tests",
    "bump.mjs",
    "deploy.mjs",
    "esbuild.config.mjs",
    "package-plugin.mjs",
    "vitest.config.mts",
  ]),
  ...obsidianmd.configs.recommended,
  {
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: ["eslint.config.*"],
        },
      },
    },
    rules: {
      // Die Plugin-Oberfläche ist bewusst auf Deutsch; die englische
      // Sentence-Case-Regel erzeugt bei deutschen Substantiven Fehlalarme.
      "obsidianmd/ui/sentence-case": "off",
      // Nicht relevante Demo-Regel aus dem Sample-Plugin.
      "obsidianmd/sample-names": "off",
    },
  },
  {
    files: ["package.json"],
    rules: {
      // Nur in Tests als YAML-Referenz-Orakel genutzt (nie im Plugin-Bundle).
      "depend/ban-dependencies": ["error", { allowed: ["js-yaml"] }],
    },
  },
]);
