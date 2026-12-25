import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/** Newest modification time of a non-test .ts file below a directory. */
function newestSource(dir: string): number {
  let newest = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) newest = Math.max(newest, newestSource(path));
    else if (entry.name.endsWith(".ts")) newest = Math.max(newest, statSync(path).mtimeMs);
  }
  return newest;
}

/**
 * bundle.test.ts checks the built dist/main.js. If that is older than src/, it
 * would check yesterday's state and still report green, so rebuild it first —
 * whoever calls `vitest run` directly gets a current bundle too.
 */
export default function setup(): void {
  const stale = !existsSync("dist/main.js") || statSync("dist/main.js").mtimeMs < newestSource("src");
  if (stale) execFileSync("node", ["esbuild.config.mjs", "production"], { stdio: "ignore" });
}
