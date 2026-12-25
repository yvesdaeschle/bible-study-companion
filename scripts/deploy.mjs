/**
 * Copies the built plugin into an Obsidian vault: `--vault <path>`,
 * `OBSIDIAN_PLUGIN_DIR`, or the vault in `.deploy-target` (see deploy-target.mjs).
 * Without one it stops and says how to name it.
 */
import { copyFile, mkdir, access, lstat, readlink } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { NO_TARGET_HINT, resolveDeployTarget } from "./deploy-target.mjs";

const TARGET = resolveDeployTarget();
if (!TARGET) {
  console.error(NO_TARGET_HINT);
  process.exit(1);
}

const ARTIFACTS = ["manifest.json", "main.js", "styles.css"];
const SOURCE_DIR = "dist";

const missing = [];
for (const file of ARTIFACTS) {
  try {
    await access(resolve(join(SOURCE_DIR, file)));
  } catch {
    missing.push(file);
  }
}
if (missing.length) {
  console.error(`Abgebrochen — es fehlen gebaute Dateien: ${missing.join(", ")}`);
  console.error("Zuerst npm run build (npm run installieren macht beides).");
  process.exit(1);
}

if (existsSync(TARGET)) {
  try {
    const stat = await lstat(TARGET);
    if (stat.isSymbolicLink()) {
      const linkTarget = resolve(join(TARGET, ".."), await readlink(TARGET));
      const distDir = resolve(SOURCE_DIR);
      if (linkTarget === distDir) {
        console.log(`\n✓ Das Ziel ist mit ${SOURCE_DIR}/ verknüpft und damit aktuell: ${TARGET}`);
        console.log("In Obsidian: das Plugin aus- und wieder einschalten.");
        process.exit(0);
      }
    }
  } catch {
    // If lstat/readlink fails, carry on with the regular copy
  }
}

await mkdir(TARGET, { recursive: true });
for (const file of ARTIFACTS) {
  await copyFile(resolve(join(SOURCE_DIR, file)), join(TARGET, file));
  console.log(`  ✓ ${file}`);
}
console.log(`\nKopiert nach ${TARGET}`);
console.log("In Obsidian: das Plugin aus- und wieder einschalten.");
