/**
 * Raises the version number in step in package.json, manifest.json, versions.json
 * and in the README's version badge.
 *
 * Usage:
 *   node scripts/version-bump.mjs [patch|minor|major|<exact-version>]
 */
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

export function computeNewVersion(oldVersion, kind = "patch") {
  const match = /^(\d+)\.(\d+)\.(\d+)(.*)$/.exec(oldVersion.trim());
  if (!match) {
    throw new Error(`Invalid SemVer version: "${oldVersion}"`);
  }
  let [_, major, minor, patch] = match;
  let numMajor = Number(major);
  let numMinor = Number(minor);
  let numPatch = Number(patch);

  if (kind === "major") {
    numMajor += 1;
    numMinor = 0;
    numPatch = 0;
  } else if (kind === "minor") {
    numMinor += 1;
    numPatch = 0;
  } else if (kind === "patch" || !kind) {
    numPatch += 1;
  } else if (/^\d+\.\d+\.\d+/.test(kind)) {
    return kind;
  } else {
    throw new Error(`Unknown version kind: "${kind}". Allowed: patch, minor, major or X.Y.Z`);
  }

  return `${numMajor}.${numMinor}.${numPatch}`;
}

/**
 * Carries the README's version badge along. A README without a badge is left
 * alone; shields.io writes a hyphen in the version twice.
 */
async function syncReadmeBadge(cwd, version) {
  const readmePath = resolve(cwd, "README.md");
  let readme;
  try {
    readme = await readFile(readmePath, "utf8");
  } catch {
    return;
  }
  const badge = /(badge\/version-)[^"\s)]*?(-blue\.svg)/;
  if (!badge.test(readme)) return;
  await writeFile(readmePath, readme.replace(badge, "$1" + version.replace(/-/g, "--") + "$2"), "utf8");
}

export async function bumpVersion(cwd = process.cwd(), kind = process.argv[2] ?? "patch") {
  const pkgPath = resolve(cwd, "package.json");
  const manifestPath = resolve(cwd, "manifest.json");
  const versionsPath = resolve(cwd, "versions.json");

  const pkgContent = await readFile(pkgPath, "utf8");
  const manifestContent = await readFile(manifestPath, "utf8");
  const versionsContent = await readFile(versionsPath, "utf8");

  const pkg = JSON.parse(pkgContent);
  const manifest = JSON.parse(manifestContent);
  const versions = JSON.parse(versionsContent);

  const oldVersion = manifest.version || pkg.version;
  const newVersion = computeNewVersion(oldVersion, kind);

  pkg.version = newVersion;
  manifest.version = newVersion;
  versions[newVersion] = manifest.minAppVersion || "1.7.2";

  await writeFile(pkgPath, JSON.stringify(pkg, null, 2) + "\n", "utf8");
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  await writeFile(versionsPath, JSON.stringify(versions, null, 2) + "\n", "utf8");

  await syncReadmeBadge(cwd, newVersion);

  console.log(`Version raised: ${oldVersion} -> ${newVersion}`);
  return { oldVersion, newVersion };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    await bumpVersion();
  } catch (err) {
    console.error("Could not raise the version:", err);
    process.exit(1);
  }
}
