import esbuild from "esbuild";
import process from "process";
import builtins from "builtin-modules";
import { copyFileSync, mkdirSync } from "fs";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));

const banner = `/*
 * Bible Study Companion — generierte Datei, nicht bearbeiten.
 * Quellcode: src/
 */`;

const production = process.argv[2] === "production";

const context = await esbuild.context({
  banner: { js: banner },
  entryPoints: ["src/main.ts"],
  bundle: true,
  // Alles, was Obsidian zur Laufzeit selbst bereitstellt, darf nicht gebündelt werden.
  external: [
    "obsidian",
    "electron",
    "@codemirror/autocomplete",
    "@codemirror/collab",
    "@codemirror/commands",
    "@codemirror/language",
    "@codemirror/lint",
    "@codemirror/search",
    "@codemirror/state",
    "@codemirror/view",
    "@lezer/common",
    "@lezer/highlight",
    "@lezer/lr",
    ...builtins,
  ],
  format: "cjs",
  target: "es2018",
  logLevel: "info",
  sourcemap: production ? false : "inline",
  treeShaking: true,
  outfile: "dist/main.js",
  minify: production,
});

// Kopiert Manifest und Styles in die dist/ für Deployment
function copyStaticFiles() {
  const distDir = resolve(__dirname, "dist");
  mkdirSync(distDir, { recursive: true });
  copyFileSync(resolve(__dirname, "manifest.json"), resolve(distDir, "manifest.json"));
  copyFileSync(resolve(__dirname, "styles.css"), resolve(distDir, "styles.css"));
}

if (production) {
  await context.rebuild();
  copyStaticFiles();
  await context.dispose();
} else {
  await context.watch();
  copyStaticFiles();
}
