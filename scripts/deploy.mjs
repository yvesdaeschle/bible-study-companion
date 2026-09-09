/**
 * Kopiert das gebaute Plugin in den Obsidian-Vault.
 * Ziel per Umgebungsvariable OBSIDIAN_PLUGIN_DIR überschreibbar.
 */
import { copyFile, mkdir, access } from "node:fs/promises";
import { join, resolve } from "node:path";

const TARGET =
  process.env.OBSIDIAN_PLUGIN_DIR ??
  "/Users/yves/Documents/Notes/.obsidian/plugins/bible-study-companion";

const ARTEFAKTE = ["manifest.json", "main.js", "styles.css"];
const QUELLVERZEICHNIS = "dist";

const fehlend = [];
for (const datei of ARTEFAKTE) {
  try {
    await access(resolve(join(QUELLVERZEICHNIS, datei)));
  } catch {
    fehlend.push(datei);
  }
}
if (fehlend.length) {
  console.error(`Deploy abgebrochen — fehlende Artefakte: ${fehlend.join(", ")}`);
  console.error("Zuerst `npm run build` ausführen.");
  process.exit(1);
}

await mkdir(TARGET, { recursive: true });
for (const datei of ARTEFAKTE) {
  await copyFile(resolve(join(QUELLVERZEICHNIS, datei)), join(TARGET, datei));
  console.log(`  ✓ ${datei}`);
}
console.log(`\nDeployt nach ${TARGET}`);
console.log("In Obsidian: Einstellungen → Community-Plugins → neu laden.");
