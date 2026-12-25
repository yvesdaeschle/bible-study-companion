#!/usr/bin/env node
/**
 * Compiles the plugin against the type definitions of the oldest Obsidian the
 * manifest promises (`minAppVersion`), so an API added later shows up as a
 * compile error instead of an exception on an older Obsidian (T5).
 *
 * The definitions come from npm (`obsidian@<minAppVersion>`) into
 * `node_modules/.cache/obsidian-<version>`; the first run needs the network,
 * later ones do not. The release runs this check.
 *
 *   npm run check:obsidian-min
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Errors that are no problem on the old version, each with its reason. Only a
 * property may stand here: a method marked `override` that the old base class
 * lacks is a callback the old Obsidian never calls.
 */
export const ALLOWED = [
  {
    match: /^src\/main\.ts\(\d+,\d+\): error TS4113: This member cannot have an 'override' modifier because it is not declared in the base class 'Plugin'\.$/,
    why: "`settings` is the plugin's own field; Obsidian declares `Plugin.settings` only since 1.13.0, as a type.",
  },
];

/** The error lines of a `tsc` run that no entry of `allowed` explains. */
export function unexpectedErrors(output, allowed = ALLOWED) {
  return output
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => / error TS\d+:/.test(line))
    .filter((line) => !allowed.some((entry) => entry.match.test(line)));
}

function main() {
  const { minAppVersion } = JSON.parse(readFileSync(join(ROOT, "manifest.json"), "utf8"));
  const cache = join(ROOT, "node_modules", ".cache", `obsidian-${minAppVersion}`);
  const typings = join(cache, "node_modules", "obsidian", "obsidian.d.ts");
  if (!existsSync(typings)) {
    console.log(`Lade die Typdefinitionen von Obsidian ${minAppVersion} …`);
    mkdirSync(cache, { recursive: true });
    const install = spawnSync(
      "npm",
      ["install", "--no-save", "--no-audit", "--no-fund", "--prefix", cache, `obsidian@${minAppVersion}`],
      { stdio: "inherit" },
    );
    if (install.status !== 0 || !existsSync(typings)) {
      console.error(`Die Typdefinitionen von Obsidian ${minAppVersion} ließen sich nicht laden (Netz?).`);
      process.exit(1);
    }
  }

  const config = join(cache, "tsconfig.json");
  writeFileSync(
    config,
    JSON.stringify({
      extends: join(ROOT, "tsconfig.json"),
      compilerOptions: { baseUrl: ROOT, paths: { obsidian: [typings] }, typeRoots: [join(ROOT, "node_modules", "@types")] },
      include: [join(ROOT, "src", "**", "*.ts")],
    }),
  );
  const tsc = spawnSync(join(ROOT, "node_modules", ".bin", "tsc"), ["--noEmit", "--skipLibCheck", "-p", config], {
    cwd: ROOT,
    encoding: "utf8",
  });
  const errors = unexpectedErrors(`${tsc.stdout}\n${tsc.stderr}`);
  if (errors.length > 0) {
    console.error(`Gegen Obsidian ${minAppVersion} (minAppVersion) kompiliert der Code nicht:\n`);
    for (const line of errors) console.error(`  ${line}`);
    console.error(
      "\nEine dieser Schnittstellen gibt es dort noch nicht. Entweder anders lösen oder " +
        "minAppVersion in manifest.json anheben (das „@since“ der Deklaration nennt die Version).",
    );
    process.exit(1);
  }
  console.log(`Der Code kompiliert gegen Obsidian ${minAppVersion} (minAppVersion).`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
