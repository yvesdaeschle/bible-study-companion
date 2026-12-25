import { describe, expect, it } from "vitest";
import { assembleTargets } from "./support/vaultTargets";

/**
 * The real vault is a second target only when it is named on purpose.
 * The synthetic vault is described here by two numbers; what it is made of is
 * tested in `syntheticVault.test.ts`.
 */

const synthetic = {
  root: "/tmp/synthetic",
  verseCount: 35062,
  superscriptions: [
    { book: "Psalm", chapter: 1 },
    { book: "Psalm", chapter: 2 },
    { book: "Klagelieder", chapter: 1 },
  ],
};

describe("assembleTargets", () => {
  it("offers only the synthetic vault when nothing is named", () => {
    const targets = assembleTargets(synthetic, {}, () => {
      throw new Error("must not look at any path when no vault is named");
    });
    expect(targets.map((t) => t.name)).toEqual(["synthetic"]);
    expect(targets[0].real).toBe(false);
  });

  it("takes the synthetic vault's own figures as what to expect of it", () => {
    const [target] = assembleTargets(synthetic, {});
    expect(target.superscriptions).toEqual({ total: 3, perBook: { Psalm: 2, Klagelieder: 1 } });
    expect(target.minVerses).toBe(35061);
  });

  it("adds the named vault as a second target with the figures known of the real one", () => {
    const targets = assembleTargets(synthetic, { VAULT_PATH: "/somewhere/vault" }, () => true, () => undefined);
    expect(targets.map((t) => t.name)).toEqual(["synthetic", "real"]);
    expect(targets[1]).toMatchObject({
      root: "/somewhere/vault",
      bibleFolder: "_System/Bibel",
      real: true,
      minVerses: 31000,
      superscriptions: { total: 118, perBook: { Psalm: 118 } },
    });
  });

  it("fails loudly when the named vault has no Bible folder", () => {
    expect(() => assembleTargets(synthetic, { VAULT_PATH: "/nowhere" }, () => false, () => undefined)).toThrow(/VAULT_PATH.*_System\/Bibel/);
  });

  it("looks for the Bible where the vault's plugin settings put it", () => {
    const seen: string[] = [];
    const targets = assembleTargets(
      synthetic,
      { VAULT_PATH: "/test/vault" },
      (path) => (seen.push(path), true),
      () => "Resources/Bibel/",
    );
    expect(targets[1].bibleFolder).toBe("Resources/Bibel");
    expect(seen).toEqual(["/test/vault/Resources/Bibel"]);
  });

  it("lets BIBLE_FOLDER override the plugin setting", () => {
    const targets = assembleTargets(synthetic, { VAULT_PATH: "/v", BIBLE_FOLDER: "Bibel" }, () => true, () => "Resources/Bibel");
    expect(targets[1].bibleFolder).toBe("Bibel");
  });

  it("treats an empty VAULT_PATH as not named", () => {
    expect(assembleTargets(synthetic, { VAULT_PATH: "" }).map((t) => t.name)).toEqual(["synthetic"]);
  });
});
