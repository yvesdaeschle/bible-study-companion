/**
 * Erhöht die Versionsnummer synchron in package.json, manifest.json und versions.json.
 *
 * Aufruf:
 *   node scripts/version-bump.mjs [patch|minor|major|<exakte-version>]
 */
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

export function computeNewVersion(oldVersion, kind = "patch") {
  const match = /^(\d+)\.(\d+)\.(\d+)(.*)$/.exec(oldVersion.trim());
  if (!match) {
    throw new Error(`Ungültige SemVer-Version: "${oldVersion}"`);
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
    throw new Error(`Unbekannter Versionstyp: "${kind}". Erlaubt: patch, minor, major oder X.Y.Z`);
  }

  return `${numMajor}.${numMinor}.${numPatch}`;
}

export async function bumpVersion(cwd = process.cwd(), kind = process.argv[2] ?? "patch") {
  const pkgPfad = resolve(cwd, "package.json");
  const manifestPfad = resolve(cwd, "manifest.json");
  const versionsPfad = resolve(cwd, "versions.json");

  const pkgInhalt = await readFile(pkgPfad, "utf8");
  const manifestInhalt = await readFile(manifestPfad, "utf8");
  const versionsInhalt = await readFile(versionsPfad, "utf8");

  const pkg = JSON.parse(pkgInhalt);
  const manifest = JSON.parse(manifestInhalt);
  const versions = JSON.parse(versionsInhalt);

  const oldVersion = manifest.version || pkg.version;
  const newVersion = computeNewVersion(oldVersion, kind);

  pkg.version = newVersion;
  manifest.version = newVersion;
  versions[newVersion] = manifest.minAppVersion || "1.4.0";

  await writeFile(pkgPfad, JSON.stringify(pkg, null, 2) + "\n", "utf8");
  await writeFile(manifestPfad, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  await writeFile(versionsPfad, JSON.stringify(versions, null, 2) + "\n", "utf8");

  console.log(`Version erhöht: ${oldVersion} -> ${newVersion}`);
  return { oldVersion, newVersion };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    await bumpVersion();
  } catch (err) {
    console.error("Fehler beim Erhöhen der Version:", err);
    process.exit(1);
  }
}
