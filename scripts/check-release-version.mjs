/**
 * Refuses a release whose tag does not match the files it would publish.
 *
 * The release workflow runs this before it packages anything. A tag such as
 * `v0.9.30` must equal `v` plus the version in `manifest.json`; `package.json`
 * and the last entry of `versions.json` must name the same version, and that
 * entry must map it to the manifest's `minAppVersion`. All problems are
 * reported at once.
 *
 * Usage:
 *   node scripts/check-release-version.mjs [tag]
 * The tag defaults to the environment variable GITHUB_REF_NAME.
 */
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

export function checkReleaseVersion(tag, manifest, packageJson, versions) {
  const problems = [];

  const expectedTag = `v${manifest.version}`;
  if (tag !== expectedTag) {
    problems.push(
      `The tag is "${tag}", but manifest.json says version ${manifest.version}; ` +
        `the tag has to be "${expectedTag}".`,
    );
  }

  if (packageJson.version !== manifest.version) {
    problems.push(
      `package.json says version ${packageJson.version}, manifest.json says ${manifest.version}.`,
    );
  }

  const keys = Object.keys(versions);
  const last = keys[keys.length - 1];
  if (last !== manifest.version) {
    problems.push(`versions.json ends with ${last}, not with ${manifest.version}.`);
  } else if (versions[last] !== manifest.minAppVersion) {
    problems.push(
      `versions.json maps ${last} to minAppVersion ${versions[last]}, ` +
        `but manifest.json says ${manifest.minAppVersion}.`,
    );
  }

  return { ok: problems.length === 0, problems };
}

async function readJson(path) {
  return JSON.parse(await readFile(resolve(path), "utf8"));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const tag = process.argv[2] ?? process.env.GITHUB_REF_NAME;
  if (!tag) {
    console.error("No tag given: pass it as an argument or set GITHUB_REF_NAME.");
    process.exit(2);
  }
  const [manifest, packageJson, versions] = await Promise.all([
    readJson("manifest.json"),
    readJson("package.json"),
    readJson("versions.json"),
  ]);
  const { ok, problems } = checkReleaseVersion(tag, manifest, packageJson, versions);
  if (!ok) {
    console.error(`Release ${tag} refused:`);
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exit(1);
  }
  console.log(`Release ${tag} matches manifest.json, package.json and versions.json.`);
}
