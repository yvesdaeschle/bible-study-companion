/**
 * Where a deploy goes. A module of its own so that reading the target never
 * runs a deploy: `deploy.mjs` copies files as soon as it is imported.
 *
 * There is no built-in vault (O1): a clone used to deploy into a personal
 * vault whenever no target was named. The target is
 * `--vault <path>`, `OBSIDIAN_PLUGIN_DIR`, or the vault named in
 * `.deploy-target` in the project folder — a file git ignores, written by
 * `npm run einrichten`. Without any of them there is no target.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const PLUGIN_ID = "bible-study-companion";
export const DEPLOY_TARGET_FILE = join(resolve(dirname(fileURLToPath(import.meta.url)), ".."), ".deploy-target");

/** The vault path in a `.deploy-target` file: its first line that is neither empty nor a comment. */
export function readDeployTargetFile(path = DEPLOY_TARGET_FILE) {
  if (!existsSync(path)) return null;
  const line = readFileSync(path, "utf8")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l !== "" && !l.startsWith("#"));
  return line ?? null;
}

function pluginDir(vault, env) {
  const expanded = vault.startsWith("~/") && env.HOME ? join(env.HOME, vault.slice(2)) : vault;
  return resolve(join(expanded, ".obsidian", "plugins", PLUGIN_ID));
}

/** The plugin folder to copy into, or null when none was named. */
export function resolveDeployTarget(
  argv = process.argv,
  env = process.env,
  readLocal = () => readDeployTargetFile(env.BSC_DEPLOY_TARGET_FILE ?? DEPLOY_TARGET_FILE),
) {
  const vaultIndex = argv.indexOf("--vault");
  if (vaultIndex !== -1 && argv[vaultIndex + 1]) return pluginDir(argv[vaultIndex + 1], env);
  const vaultEqual = argv.find((arg) => typeof arg === "string" && arg.startsWith("--vault="));
  if (vaultEqual) return pluginDir(vaultEqual.slice(8), env);
  if (env.OBSIDIAN_PLUGIN_DIR) return env.OBSIDIAN_PLUGIN_DIR;
  const local = readLocal();
  return local ? pluginDir(local, env) : null;
}

/** What to say when there is no target. */
export const NO_TARGET_HINT = [
  "Wohin? Es ist kein Vault angegeben.",
  "  Einmalig:  npm run installieren -- --vault /Pfad/zum/Vault",
  "  Dauerhaft: den Vault-Pfad als einzige Zeile in .deploy-target im Projektordner eintragen",
  "             (npm run einrichten macht das; die Datei kommt nicht ins Repository).",
].join("\n");
