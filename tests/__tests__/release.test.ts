import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { computeNewVersion, bumpVersion } from "../../scripts/version-bump.mjs";
import {
  parseReleaseArgs,
  releaseProblems,
  describeTarget,
  dirtyTrackedFiles,
  planRelease,
  RELEASE_FILES,
} from "../../scripts/release.mjs";
import { resolveDeployTarget } from "../../scripts/deploy-target.mjs";
import { checkReleaseVersion } from "../../scripts/check-release-version.mjs";
import { ALLOWED, unexpectedErrors } from "../../scripts/check-min-obsidian.mjs";

/** Release and tooling: version files, the version bump, the release gate. */

const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const manifest = read("manifest.json");
const versions: Record<string, string> = read("versions.json");
const pkg = read("package.json");

/** Negative if a is older than b. */
function compareVersions(a: string, b: string): number {
  const x = a.split(".").map(Number);
  const y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  }
  return 0;
}

describe("manifest", () => {
  it("keeps the plugin id", () => {
    expect(manifest.id).toBe("bible-study-companion");
  });

  it("names the same version in manifest.json and package.json", () => {
    expect(manifest.version).toBe(pkg.version);
  });

  it("ends versions.json with this version, never claiming a higher minimum than the manifest", () => {
    const keys = Object.keys(versions);
    const last = keys[keys.length - 1];
    expect(last).toBe(manifest.version);
    // Equal is what a release needs (`check-release-version.mjs` insists on it). Between
    // raising `minAppVersion` and the next version bump, which writes the new entry,
    // the entry is legitimately lower; it must never be higher.
    expect(compareVersions(versions[last], manifest.minAppVersion)).toBeLessThanOrEqual(0);
  });

  it("shows the minimum Obsidian version badge dynamically from manifest.json", () => {
    const readme = readFileSync("README.md", "utf8");
    expect(readme).toContain("badge/dynamic/json");
    expect(readme).toContain("manifest.json");
    expect(readme).toContain("label=Obsidian");
    expect(manifest.minAppVersion).toMatch(/^\d+\.\d+\.\d+$/);
  });
});

/**
 * The manifest must not promise an Obsidian version the code cannot run on
 * (`manifest.json` once said 1.4.0 while `Workspace.revealLeaf` needs 1.7.2).
 * `npm run check:obsidian-min` compiles against that version's typings, and the
 * release runs it; this checks how it reads the compiler's output.
 */
describe("check-min-obsidian.mjs", () => {
  it("reports an API the old Obsidian lacks", () => {
    const output = "src/main.ts(12,5): error TS2339: Property 'revealLeaf' does not exist on type 'Workspace'.";
    expect(unexpectedErrors(output)).toEqual([output]);
  });

  it("lets only the plugin's own `settings` field through, not an override of a missing method", () => {
    const field = "src/main.ts(87,12): error TS4113: This member cannot have an 'override' modifier because it is not declared in the base class 'Plugin'.";
    const method = "src/views/BibleReaderView.ts(40,3): error TS4113: This member cannot have an 'override' modifier because it is not declared in the base class 'ItemView'.";
    expect(unexpectedErrors(`${field}\n${method}`)).toEqual([method]);
    expect(ALLOWED.every((entry) => entry.why.length > 0)).toBe(true);
  });

  it("is part of the release", () => {
    expect(readFileSync("scripts/release.mjs", "utf8")).toContain('run("node", ["scripts/check-min-obsidian.mjs"])');
  });
});

describe("version-bump.mjs", () => {
  it("bumps the patch version by default", () => {
    expect(computeNewVersion("0.9.0", "patch")).toBe("0.9.1");
    expect(computeNewVersion("0.9.0")).toBe("0.9.1");
    expect(computeNewVersion("1.2.9")).toBe("1.2.10");
  });

  it("bumps the minor version and resets the patch", () => {
    expect(computeNewVersion("0.9.5", "minor")).toBe("0.10.0");
    expect(computeNewVersion("1.0.3", "minor")).toBe("1.1.0");
  });

  it("bumps the major version and resets minor and patch", () => {
    expect(computeNewVersion("0.9.5", "major")).toBe("1.0.0");
  });

  it("accepts an explicit version", () => {
    expect(computeNewVersion("0.9.0", "1.0.0-beta.1")).toBe("1.0.0-beta.1");
  });

  it("throws on an invalid version number", () => {
    expect(() => computeNewVersion("ungültig")).toThrow();
  });
});

describe("version-bump.mjs — the README badge", () => {
  async function project(readme: string | null) {
    const dir = await mkdtemp(join(tmpdir(), "bsc-bump-"));
    await writeFile(join(dir, "package.json"), JSON.stringify({ version: "0.9.24" }));
    await writeFile(join(dir, "manifest.json"), JSON.stringify({ version: "0.9.24", minAppVersion: "1.4.0" }));
    await writeFile(join(dir, "versions.json"), JSON.stringify({ "0.9.24": "1.4.0" }));
    if (readme !== null) await writeFile(join(dir, "README.md"), readme);
    return dir;
  }

  it("moves the version badge along with the version", async () => {
    const dir = await project(
      "# Titel\n\n[![Version](https://img.shields.io/badge/version-0.9.24-blue.svg)](https://example.org)\n\nText 0.9.24 bleibt.\n",
    );
    try {
      await bumpVersion(dir, "patch");

      const readme = await readFile(join(dir, "README.md"), "utf8");
      expect(readme).toContain("badge/version-0.9.25-blue.svg");
      expect(readme, "prose is not a badge").toContain("Text 0.9.24 bleibt.");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("spells a pre-release the way shields.io wants it", async () => {
    const dir = await project("[![Version](https://img.shields.io/badge/version-0.9.24-blue.svg)](x)\n");
    try {
      await bumpVersion(dir, "1.0.0-beta.1");

      expect(await readFile(join(dir, "README.md"), "utf8")).toContain("badge/version-1.0.0--beta.1-blue.svg");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("does not need a README", async () => {
    const dir = await project(null);
    try {
      await expect(bumpVersion(dir, "patch")).resolves.toMatchObject({ newVersion: "0.9.25" });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

/**
 * The release workflow refuses a tag that does not match the files it would
 * publish. The rule is a function so it is checked here, without pushing a tag.
 */

const files = (version: string, minApp = "1.7.2") => ({
  manifest: { version, minAppVersion: minApp },
  packageJson: { version },
  versions: { "0.9.29": "1.4.0", [version]: minApp } as Record<string, string>,
});

const check = (tag: string, version = "0.9.30") => {
  const f = files(version);
  return checkReleaseVersion(tag, f.manifest, f.packageJson, f.versions);
};

describe("checkReleaseVersion", () => {
  it("accepts a tag that is `v` plus the version in all three files", () => {
    expect(check("v0.9.30")).toEqual({ ok: true, problems: [] });
  });

  it("refuses a tag without the leading v", () => {
    const result = check("0.9.30");
    expect(result.ok).toBe(false);
    expect(result.problems.join("\n")).toContain("v0.9.30");
  });

  it("refuses a tag one patch version off", () => {
    const result = check("v0.9.31");
    expect(result.ok).toBe(false);
    expect(result.problems.join("\n")).toContain("manifest.json");
  });

  it("refuses a manifest that differs from package.json", () => {
    const f = files("0.9.30");
    const result = checkReleaseVersion("v0.9.30", f.manifest, { version: "0.9.29" }, f.versions);
    expect(result.ok).toBe(false);
    expect(result.problems.join("\n")).toContain("package.json");
  });

  it("refuses a versions.json whose last entry is another version", () => {
    const f = files("0.9.30");
    const result = checkReleaseVersion("v0.9.30", f.manifest, f.packageJson, { "0.9.29": "1.4.0" });
    expect(result.ok).toBe(false);
    expect(result.problems.join("\n")).toContain("versions.json");
  });

  it("refuses a versions.json entry that names another minimum Obsidian version", () => {
    const f = files("0.9.30");
    const result = checkReleaseVersion("v0.9.30", f.manifest, f.packageJson, { "0.9.30": "1.4.0" });
    expect(result.ok).toBe(false);
    expect(result.problems.join("\n")).toContain("minAppVersion");
  });

  it("reports every problem at once, not just the first", () => {
    const result = checkReleaseVersion("v9.9.9", { version: "0.9.30", minAppVersion: "1.7.2" }, { version: "0.9.29" }, {
      "0.9.28": "1.4.0",
    });
    expect(result.problems.length).toBeGreaterThanOrEqual(3);
  });
});

describe("release script", () => {
  it("defaults to a patch release that pushes and deploys, and asks first", () => {
    expect(parseReleaseArgs([])).toEqual({
      kind: "patch", vault: null, deploy: true, push: true, dryRun: false, yes: false,
    });
  });

  it("reads kind, vault and the switches", () => {
    expect(parseReleaseArgs(["minor", "--vault", "/v", "--dry-run", "--yes"])).toMatchObject({
      kind: "minor", vault: "/v", dryRun: true, yes: true,
    });
    expect(parseReleaseArgs(["1.2.3"]).kind).toBe("1.2.3");
  });

  it("--no-push also means no deploy: a deploy of something not on origin is not offered", () => {
    expect(parseReleaseArgs(["--no-push"])).toMatchObject({ push: false, deploy: false });
    expect(parseReleaseArgs(["--no-deploy"])).toMatchObject({ push: true, deploy: false });
  });

  it("refuses what it does not know and a --vault without a path", () => {
    expect(() => parseReleaseArgs(["--force"])).toThrow(/Unknown argument/);
    expect(() => parseReleaseArgs(["--vault"])).toThrow(/needs a path/);
    expect(() => parseReleaseArgs(["--vault", "--yes"])).toThrow(/needs a path/);
  });

  it("stops off main, with uncommitted files, or behind origin", () => {
    expect(releaseProblems({ branch: "main", dirtyFiles: [], behind: 0 })).toEqual([]);
    expect(releaseProblems({ branch: "wip", dirtyFiles: [], behind: 0 })[0]).toMatch(/Not on main/);
    expect(releaseProblems({ branch: "main", dirtyFiles: ["a.ts", "b.ts"], behind: 0 })[0]).toMatch(/a\.ts, b\.ts/);
    expect(releaseProblems({ branch: "main", dirtyFiles: [], behind: 2 })[0]).toMatch(/2 commit/);
  });

  it("stops when the release tag already exists", () => {
    expect(releaseProblems({ branch: "main", dirtyFiles: [], behind: 0, tag: "v1.0.0", tagExists: true })[0])
      .toMatch(/v1\.0\.0 already exists/);
  });

  it("counts only changed tracked files as unclean, not untracked ones", () => {
    const porcelain = " M src/main.ts\n?? notes.md\nA  neu.ts\n";
    expect(dirtyTrackedFiles(porcelain)).toEqual(["src/main.ts", "neu.ts"]);
    expect(dirtyTrackedFiles("?? notes.md\n")).toEqual([]);
  });

  it("commits only the files the version bump writes, without a foreign co-author", () => {
    const source = readFileSync("scripts/release.mjs", "utf8");
    expect(source).not.toMatch(/"add", "-A"|add -A/);
    expect(source).not.toMatch(/Copilot/);
    expect(RELEASE_FILES).toEqual(["package.json", "manifest.json", "versions.json", "README.md"]);
  });

  it("bumps when the current version is tagged", () => {
    expect(planRelease({ current: "0.13.0", kind: "patch", currentTagExists: true })).toEqual({ version: "0.13.1", bump: true });
    expect(planRelease({ current: "0.13.0", kind: "minor", currentTagExists: true })).toEqual({ version: "0.14.0", bump: true });
  });

  it("only tags when the files are already bumped and the tag is missing", () => {
    expect(planRelease({ current: "0.13.1", kind: "patch", currentTagExists: false })).toEqual({ version: "0.13.1", bump: false });
    expect(planRelease({ current: "0.13.1", kind: "0.13.1", currentTagExists: false })).toEqual({ version: "0.13.1", bump: false });
    expect(planRelease({ current: "0.13.1", kind: "0.14.0", currentTagExists: false }).problem).toMatch(/not tagged yet/);
  });

  it("publishes the plugin files together as a zip download", () => {
    const workflow = readFileSync(".github/workflows/release.yml", "utf8");
    expect(workflow).toContain('zip -j -X "dist/bible-study-companion-$VERSION.zip"');
    expect(workflow).toContain('"dist/bible-study-companion-$VERSION.zip"');
  });

  it("labels the target so the real vault cannot be confirmed by accident", () => {
    expect(describeTarget("/Users/x/Documents/Notes/.obsidian/plugins/p")).toContain("REAL VAULT");
    expect(describeTarget("/Users/x/dev/testVault/.obsidian/plugins/p")).toContain("test vault");
  });

  it("reading the deploy target has no side effect (it lives apart from the copying script)", () => {
    expect(resolveDeployTarget(["node", "x", "--vault", "/v"], {})).toBe("/v/.obsidian/plugins/bible-study-companion");
  });
});

describe("deploy target (O1)", () => {
  const none = () => null;

  it("has no built-in vault: without --vault, OBSIDIAN_PLUGIN_DIR or .deploy-target there is none", () => {
    expect(resolveDeployTarget(["node", "deploy"], {}, none)).toBeNull();
  });

  it("takes the vault from the ignored local file, with ~ for the home folder", () => {
    expect(resolveDeployTarget(["node", "deploy"], { HOME: "/Users/x" }, () => "~/Notes")).toBe(
      "/Users/x/Notes/.obsidian/plugins/bible-study-companion",
    );
  });

  it("lets --vault and OBSIDIAN_PLUGIN_DIR win over the local file", () => {
    expect(resolveDeployTarget(["node", "deploy", "--vault", "/v"], {}, () => "/lokal")).toBe(
      "/v/.obsidian/plugins/bible-study-companion",
    );
    expect(resolveDeployTarget(["node", "deploy"], { OBSIDIAN_PLUGIN_DIR: "/p" }, () => "/lokal")).toBe("/p");
  });

  it("reads the first line of .deploy-target that is not a comment", async () => {
    const { readDeployTargetFile } = await import("../../scripts/deploy-target.mjs");
    const dir = await mkdtemp(join(tmpdir(), "bsc-target-"));
    try {
      await writeFile(join(dir, ".deploy-target"), "# mein Vault\n\n/Users/x/Notes\n");
      expect(readDeployTargetFile(join(dir, ".deploy-target"))).toBe("/Users/x/Notes");
      expect(readDeployTargetFile(join(dir, "fehlt"))).toBeNull();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("the deploy script stops with a German hint instead of writing anywhere", () => {
    const result = spawnSync(process.execPath, ["scripts/deploy.mjs"], {
      cwd: join(__dirname, "../.."),
      env: { PATH: process.env.PATH, BSC_DEPLOY_TARGET_FILE: "/gibt/es/nicht" },
      encoding: "utf8",
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Wohin?");
    expect(result.stderr).toContain("--vault");
    expect(result.stderr).toContain(".deploy-target");
  });

  it("installieren builds and copies without a version bump; deploy is the owner's bump-and-copy", async () => {
    const pkg = JSON.parse(await readFile(join(__dirname, "../../package.json"), "utf8"));
    expect(pkg.scripts.installieren).toBe("npm run build && node scripts/deploy.mjs");
    expect(pkg.scripts.installieren).not.toContain("version-bump");
  });
});
