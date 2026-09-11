/**
 * Erhöht die Versionsnummer synchron in package.json, manifest.json und versions.json.
 *
 * Aufruf:
 *   node scripts/version-bump.mjs [patch|minor|major|<exakte-version>]
 */
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

export function berechneNeueVersion(alteVersion, typ = "patch") {
  const match = /^(\d+)\.(\d+)\.(\d+)(.*)$/.exec(alteVersion.trim());
  if (!match) {
    throw new Error(`Ungültige SemVer-Version: "${alteVersion}"`);
  }
  let [_, major, minor, patch] = match;
  let numMajor = Number(major);
  let numMinor = Number(minor);
  let numPatch = Number(patch);

  if (typ === "major") {
    numMajor += 1;
    numMinor = 0;
    numPatch = 0;
  } else if (typ === "minor") {
    numMinor += 1;
    numPatch = 0;
  } else if (typ === "patch" || !typ) {
    numPatch += 1;
  } else if (/^\d+\.\d+\.\d+/.test(typ)) {
    return typ;
  } else {
    throw new Error(`Unbekannter Versionstyp: "${typ}". Erlaubt: patch, minor, major oder X.Y.Z`);
  }

  return `${numMajor}.${numMinor}.${numPatch}`;
}

export async function bumpVersion(cwd = process.cwd(), typ = process.argv[2] ?? "patch") {
  const pkgPfad = resolve(cwd, "package.json");
  const manifestPfad = resolve(cwd, "manifest.json");
  const versionsPfad = resolve(cwd, "versions.json");

  const pkgInhalt = await readFile(pkgPfad, "utf8");
  const manifestInhalt = await readFile(manifestPfad, "utf8");
  const versionsInhalt = await readFile(versionsPfad, "utf8");

  const pkg = JSON.parse(pkgInhalt);
  const manifest = JSON.parse(manifestInhalt);
  const versions = JSON.parse(versionsInhalt);

  const alteVersion = manifest.version || pkg.version;
  const neueVersion = berechneNeueVersion(alteVersion, typ);

  pkg.version = neueVersion;
  manifest.version = neueVersion;
  versions[neueVersion] = manifest.minAppVersion || "1.4.0";

  await writeFile(pkgPfad, JSON.stringify(pkg, null, 2) + "\n", "utf8");
  await writeFile(manifestPfad, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  await writeFile(versionsPfad, JSON.stringify(versions, null, 2) + "\n", "utf8");

  console.log(`Version erhöht: ${alteVersion} -> ${neueVersion}`);
  return { alteVersion, neueVersion };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    await bumpVersion();
  } catch (err) {
    console.error("Fehler beim Erhöhen der Version:", err);
    process.exit(1);
  }
}
