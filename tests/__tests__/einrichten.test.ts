import { afterEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
// @ts-expect-error plain .mjs script helper
import * as lib from "../../scripts/einrichten-lib.mjs";

/** `npm run einrichten`: what it decides before it runs anything. Folders are temporary. */

let root = "";
const fresh = () => (root = mkdtempSync(join(tmpdir(), "bsc-einrichten-")));
afterEach(() => root && rmSync(root, { recursive: true, force: true }));

describe("einrichten", () => {
  it("reads --vault in both spellings and refuses unknown switches", () => {
    expect(lib.parseEinrichtenArgs(["--vault", "/v"])).toMatchObject({ vault: "/v" });
    expect(lib.parseEinrichtenArgs(["--vault=/v"])).toMatchObject({ vault: "/v" });
    expect(lib.parseEinrichtenArgs(["--ohne-daten"]).unknown).toBe("--ohne-daten");
    expect(lib.parseEinrichtenArgs(["--irgendwas"]).unknown).toBe("--irgendwas");
  });

  it("needs a folder that Obsidian has opened as a vault", () => {
    const dir = fresh();
    expect(lib.vaultProblem(null)).toContain("--vault");
    expect(lib.vaultProblem(join(dir, "fehlt"))).toContain("gibt es nicht");
    expect(lib.vaultProblem(dir)).toContain("noch kein Obsidian-Vault");
    mkdirSync(join(dir, ".obsidian"));
    expect(lib.vaultProblem(dir)).toBeNull();
  });

  it("tells a missing or empty Bible folder from one with chapter files", () => {
    const dir = fresh();
    expect(lib.bibleFolderState(join(dir, "Bibel"))).toBe("missing");
    mkdirSync(join(dir, "Bibel"));
    writeFileSync(join(dir, "Bibel", ".DS_Store"), "");
    expect(lib.bibleFolderState(join(dir, "Bibel"))).toBe("empty");
    writeFileSync(join(dir, "Bibel", "Notiz.md"), "x");
    expect(lib.bibleFolderState(join(dir, "Bibel"))).toBe("other");
    mkdirSync(join(dir, "Bibel", "01 1. Mose"));
    writeFileSync(join(dir, "Bibel", "01 1. Mose", "1. Mose 1.md"), "# 1. Mose 1");
    expect(lib.bibleFolderState(join(dir, "Bibel"))).toBe("bible");
  });

  it("takes the folders the plugin already uses in this vault", () => {
    const dir = fresh();
    expect(lib.pluginSettings(dir)).toEqual({});
    const plugin = join(dir, ".obsidian", "plugins", "bible-study-companion");
    mkdirSync(plugin, { recursive: true });
    writeFileSync(join(plugin, "data.json"), JSON.stringify({ bibleFolder: "Resources/Bibel" }));
    expect(lib.pluginSettings(dir).bibleFolder).toBe("Resources/Bibel");
  });
});
