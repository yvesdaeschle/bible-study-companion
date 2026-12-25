/**
 * `npm run einrichten -- --vault <Pfad>`: everything a new Mac needs, in one go.
 *
 *  1. the vault as the default target of `npm run installieren` (`.deploy-target`),
 *  2. a check that the vault holds the Bible text (the chapter files made from
 *     the EPUB); nothing is written there,
 *  3. the plugin, built and copied into the vault.
 *
 * Every step can run again: what is there is kept. Nothing here deletes or
 * overwrites a note.
 */
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DEPLOY_TARGET_FILE, readDeployTargetFile } from "./deploy-target.mjs";
import {
  DEFAULT_BIBLE_FOLDER,
  bibleFolderState,
  parseEinrichtenArgs,
  pluginSettings,
  vaultProblem,
} from "./einrichten-lib.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function step(title) {
  console.log(`\n━━ ${title}`);
}

function fail(message) {
  console.error(`\n✗ ${message}`);
  process.exit(1);
}

function run(command, args, what) {
  const result = spawnSync(command, args, { cwd: ROOT, stdio: "inherit" });
  if (result.error) fail(`${what}: ${command} konnte nicht starten (${result.error.message}).`);
  if (result.status !== 0) fail(`${what} ist nicht durchgelaufen (siehe oben). Danach einfach noch einmal npm run einrichten.`);
}

const options = parseEinrichtenArgs(process.argv.slice(2));
if (options.help) {
  console.log("npm run einrichten -- --vault /Pfad/zum/Vault");
  process.exit(0);
}
if (options.unknown) fail(`Unbekannte Angabe: ${options.unknown}. Erlaubt: --vault <Pfad>.`);
const [major] = process.versions.node.split(".").map(Number);
if (major < 22) fail(`Node ${process.versions.node} ist zu alt; gebraucht wird 22 oder neuer (brew install node).`);

const vault = options.vault ? resolve(options.vault.replace(/^~(?=\/)/, process.env.HOME ?? "~")) : null;
const problem = vaultProblem(vault);
if (problem) fail(problem);
const settings = pluginSettings(vault);
const bibleFolder = typeof settings.bibleFolder === "string" && settings.bibleFolder ? settings.bibleFolder : DEFAULT_BIBLE_FOLDER;
console.log(`Vault: ${vault}\nBibelordner: ${bibleFolder}`);

step("1/3 Ziel für npm run installieren");
const remembered = readDeployTargetFile();
if (remembered && resolve(remembered) !== vault) {
  console.log(`  .deploy-target nannte ${remembered} — jetzt ${vault}.`);
}
writeFileSync(DEPLOY_TARGET_FILE, `# Vault, in den npm run installieren kopiert (lokal, nie im Repository)\n${vault}\n`);
console.log(`  ✓ ${vault}`);

step("2/3 Bibeltext");
const state = bibleFolderState(join(vault, bibleFolder));
if (state === "bible") {
  console.log(`  ✓ Im Vault liegt eine Bibel (${bibleFolder}).`);
} else if (state === "other") {
  console.log(
    `  ! In ${bibleFolder} liegen andere Dateien, aber keine Bibel.\n` +
      "    Liegt die Bibel woanders? Obsidian bietet sie beim Öffnen an („Diesen Ordner verwenden“).",
  );
} else {
  console.log(`  ! In ${bibleFolder} liegt noch kein Bibeltext. Die Kapiteldateien (aus der EPUB) dorthin legen.`);
}

step("3/3 Plugin");
run("npm", ["run", "build", "--silent"], "Das Bauen des Plugins");
run(process.execPath, [join(ROOT, "scripts", "deploy.mjs"), "--vault", vault], "Das Kopieren des Plugins");

console.log(`
✓ Eingerichtet.
  In Obsidian: Einstellungen → Community-Plugins → „Bible Study Companion“ einschalten
  (war es schon an: aus- und wieder einschalten). Dann ⌘P → „Bibel öffnen“.
  Später neue Plugin-Version: npm run installieren.`);
