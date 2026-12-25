import esbuild from "esbuild";
import process from "process";
import { builtinModules } from "node:module";
import { copyFileSync, mkdirSync, watch, writeFileSync } from "fs";
import { joinStyles, STYLES_DIR } from "./scripts/styles.mjs";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));

const banner = `/*
 * Bible Study Companion — generated file, do not edit.
 * Source: src/
 */`;

const production = process.argv[2] === "production";

const context = await esbuild.context({
  banner: { js: banner },
  entryPoints: ["src/main.ts"],
  bundle: true,
  // Everything Obsidian provides at run time must not be bundled.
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
    ...builtinModules,
    ...builtinModules.map((m) => `node:${m}`),
  ],
  format: "cjs",
  target: "es2018",
  logLevel: "info",
  sourcemap: production ? false : "inline",
  treeShaking: true,
  outfile: "dist/main.js",
  minify: production,
});

// Copies the manifest and styles into dist/ for deployment
function copyStaticFiles() {
  const distDir = resolve(__dirname, "dist");
  mkdirSync(distDir, { recursive: true });
  copyFileSync(resolve(__dirname, "manifest.json"), resolve(distDir, "manifest.json"));
  writeFileSync(resolve(distDir, "styles.css"), joinStyles());
}

if (production) {
  await context.rebuild();
  copyStaticFiles();
  await context.dispose();
} else {
  await context.watch();
  copyStaticFiles();
  // The stylesheet's parts are not part of the JS bundle: join them again on every change.
  watch(STYLES_DIR, () => copyStaticFiles());
}
