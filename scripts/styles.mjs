/**
 * The plugin's stylesheet is written in parts, one per view, under src/styles/
 * (C3). Obsidian loads a single styles.css; the build joins the parts in file
 * name order — the numbers keep the cascade as it was in the one file.
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const STYLES_DIR = join(resolve(dirname(fileURLToPath(import.meta.url)), ".."), "src", "styles");

/** The whole stylesheet, as Obsidian gets it. */
export function joinStyles(dir = STYLES_DIR) {
  return readdirSync(dir)
    .filter((name) => name.endsWith(".css"))
    .sort()
    .map((name) => readFileSync(join(dir, name), "utf8"))
    .join("");
}
