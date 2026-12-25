/**
 * The decisions of `npm run einrichten`, without running anything — so they can
 * be tested. See scripts/einrichten.mjs.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export const PLUGIN_ID = "bible-study-companion";
export const DEFAULT_BIBLE_FOLDER = "_System/Bibel";

/** `--vault <path>` (or `--vault=<path>`) and the switches einrichten knows. */
export function parseEinrichtenArgs(argv) {
  const options = { vault: null, help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--vault") options.vault = argv[++i] ?? null;
    else if (arg.startsWith("--vault=")) options.vault = arg.slice(8);
    else if (arg === "--help" || arg === "-h") options.help = true;
    else options.unknown = arg;
  }
  return options;
}

/** Why `vault` cannot be set up, in German — or null when it can. */
export function vaultProblem(vault) {
  if (!vault) return "Welcher Vault? npm run einrichten -- --vault /Pfad/zum/Vault";
  if (!existsSync(vault) || !statSync(vault).isDirectory()) return `Den Ordner ${vault} gibt es nicht.`;
  if (!existsSync(join(vault, ".obsidian"))) {
    return `${vault} ist noch kein Obsidian-Vault. Den Ordner einmal in Obsidian öffnen („Ordner als Vault öffnen“), dann noch einmal.`;
  }
  return null;
}

/** The plugin's settings in this vault (folders it already uses), or {}. */
export function pluginSettings(vault) {
  try {
    const data = JSON.parse(readFileSync(join(vault, ".obsidian", "plugins", PLUGIN_ID, "data.json"), "utf8"));
    return data && typeof data === "object" && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
}

/**
 * What lies in the Bible folder: `"missing"` or `"empty"` (no Bible text yet),
 * `"bible"` (chapter files are there), or `"other"` (something else lies there).
 */
export function bibleFolderState(folder) {
  if (!existsSync(folder)) return "missing";
  const entries = readdirSync(folder).filter((name) => !name.startsWith("."));
  if (entries.length === 0) return "empty";
  if (existsSync(join(folder, "01 1. Mose", "1. Mose 1.md")) || existsSync(join(folder, "01 1. Mose", "1. Mose 1.md".normalize("NFD")))) {
    return "bible";
  }
  return "other";
}
