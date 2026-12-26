import { describe, it, expect } from "vitest";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { unzipSync } from "fflate";

const read = <T = any>(path: string): T => JSON.parse(readFileSync(path, "utf8"));

const manifest = read<{ id: string; version: string; minAppVersion: string }>("manifest.json");
const pkg = read<{ version: string; scripts: Record<string, string> }>("package.json");
const lock = read<{ version: string; packages?: Record<string, { version?: string }> }>("package-lock.json");

function runNode(script: string, args: string[], cwd: string) {
  return spawnSync(process.execPath, [script, ...args], { cwd, encoding: "utf8" });
}

describe("manifest and single-source versioning", () => {
  it("keeps the plugin id and a valid semver manifest version", () => {
    expect(manifest.id).toBe("bible-study-companion");
    expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("keeps package.json and package-lock.json at 0.0.0 and has no versions.json", () => {
    expect(pkg.version).toBe("0.0.0");
    expect(lock.version).toBe("0.0.0");
    if (lock.packages?.[""]) expect(lock.packages[""].version).toBe("0.0.0");
    expect(existsSync("versions.json")).toBe(false);
  });

  it("shows the minimum Obsidian version badge dynamically from manifest.json", () => {
    const readme = readFileSync("README.md", "utf8");
    expect(readme).toContain("badge/dynamic/json");
    expect(readme).toContain("query=%24.minAppVersion");
    expect(readme).toContain("verify.yml");
    expect(readme).not.toContain("ci.yml");
  });

  it("matches the shared scripts contract with stage-mode and vault-home", () => {
    expect(pkg.scripts.bump).toBe("node bump.mjs");
    expect(pkg.scripts.deploy).toBe("node deploy.mjs deploy");
    expect(pkg.scripts.update).toBe("node deploy.mjs update");
    expect(pkg.scripts.rollback).toBe("node deploy.mjs rollback");
    expect(pkg.scripts.dev).toBe("node deploy.mjs dev");
    expect(pkg.scripts.verify).toBe("npm test && node package-plugin.mjs");
    expect(pkg.scripts.package).toBe("npm test && node package-plugin.mjs");
  });
});

describe("bump.mjs", () => {
  const bumpScript = resolve("bump.mjs");

  const withManifest = (version: string, fn: (dir: string) => void) => {
    const dir = mkdtempSync(join(tmpdir(), "bsc-bump-"));
    try {
      writeFileSync(join(dir, "manifest.json"), JSON.stringify({ id: "bible-study-companion", version }, null, 2) + "\n");
      fn(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  it("bumps patch, minor, major and explicit versions in manifest.json only", () => {
    withManifest("1.2.3", (dir) => {
      expect(runNode(bumpScript, ["patch"], dir).status).toBe(0);
      expect(read<{ version: string }>(join(dir, "manifest.json")).version).toBe("1.2.4");
      expect(runNode(bumpScript, ["minor"], dir).status).toBe(0);
      expect(read<{ version: string }>(join(dir, "manifest.json")).version).toBe("1.3.0");
      expect(runNode(bumpScript, ["major"], dir).status).toBe(0);
      expect(read<{ version: string }>(join(dir, "manifest.json")).version).toBe("2.0.0");
      expect(runNode(bumpScript, ["2.5.1"], dir).status).toBe(0);
      expect(read<{ version: string }>(join(dir, "manifest.json")).version).toBe("2.5.1");
    });
  });

  it("rejects same, lower, missing and invalid versions", () => {
    withManifest("1.2.3", (dir) => {
      expect(runNode(bumpScript, ["1.2.3"], dir).status).not.toBe(0);
      expect(runNode(bumpScript, ["1.2.2"], dir).status).not.toBe(0);
      expect(runNode(bumpScript, ["nope"], dir).status).not.toBe(0);
      expect(runNode(bumpScript, [], dir).status).not.toBe(0);
    });
  });
});

describe("package-plugin.mjs", () => {
  it("packages dist files under the plugin folder and prunes older versioned zips only", () => {
    const dir = mkdtempSync(join(tmpdir(), "bsc-pkg-"));
    try {
      mkdirSync(join(dir, "dist"), { recursive: true });
      mkdirSync(join(dir, "releases", "backup1234"), { recursive: true });
      writeFileSync(join(dir, "dist", "main.js"), "module.exports = {};");
      writeFileSync(join(dir, "dist", "styles.css"), ".x{}");
      writeFileSync(join(dir, "dist", "manifest.json"), JSON.stringify({ id: "bible-study-companion", version: "1.2.10" }));
      writeFileSync(join(dir, "releases", "bible-study-companion-1.2.2.zip"), "old");
      writeFileSync(join(dir, "releases", "bible-study-companion-1.2.11.zip"), "newer");
      writeFileSync(join(dir, "releases", "backup1234", "keep.zip"), "backup");
      const result = runNode(resolve("package-plugin.mjs"), [], dir);
      expect(result.status, result.stderr).toBe(0);
      const zipPath = join(dir, "releases", "bible-study-companion-1.2.10.zip");
      expect(existsSync(zipPath)).toBe(true);
      expect(existsSync(join(dir, "releases", "bible-study-companion-1.2.2.zip"))).toBe(false);
      expect(existsSync(join(dir, "releases", "bible-study-companion-1.2.11.zip"))).toBe(true);
      expect(existsSync(join(dir, "releases", "backup1234", "keep.zip"))).toBe(true);

      const entries = Object.keys(unzipSync(readFileSync(zipPath))).sort();
      expect(entries).toEqual([
        "bible-study-companion/main.js",
        "bible-study-companion/manifest.json",
        "bible-study-companion/styles.css",
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("GitHub workflows", () => {
  it("uses aligned verify.yml and release.yml with @v7 actions and zip publishing", () => {
    const verify = readFileSync(".github/workflows/verify.yml", "utf8");
    const release = readFileSync(".github/workflows/release.yml", "utf8");
    expect(verify).toContain("actions/checkout@v7");
    expect(verify).toContain("actions/setup-node@v7");
    expect(verify).toContain("npm run verify");
    expect(release).toContain("actions/checkout@v7");
    expect(release).toContain("actions/setup-node@v7");
    expect(release).toContain("concurrency:\n  group: release-${{ github.ref }}");
    expect(release).toContain("npm run verify");
    expect(release).toContain('"releases/bible-study-companion-$VERSION.zip"');
    expect(release).toContain("dist/main.js");
    expect(release).toContain("dist/manifest.json");
    expect(release).toContain("dist/styles.css");
    expect(existsSync(".github/workflows/ci.yml")).toBe(false);
  });
});

describe("check-min-obsidian.mjs", () => {
  it("exists and compares against manifest minAppVersion", () => {
    const source = readFileSync("scripts/check-min-obsidian.mjs", "utf8");
    expect(source).toContain("minAppVersion");
  });
});
