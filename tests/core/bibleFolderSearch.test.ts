import { describe, expect, it } from "vitest";
import { findBibleFolders } from "../../src/core/bibleFolderSearch";

describe("findBibleFolders", () => {
  it("finds the folder that holds the first and the last book", () => {
    expect(
      findBibleFolders(["Notes", "Resources", "Resources/Bibel", "Resources/Bibel/01 1. Mose", "Resources/Bibel/66 Offenbarung"]),
    ).toEqual(["Resources/Bibel"]);
  });

  it("matches book folders stored decomposed, as macOS stores umlauts", () => {
    const nfd = "Bibel/66 Offenbarung".normalize("NFD");
    expect(findBibleFolders(["Bibel/01 1. Mose".normalize("NFD"), nfd])).toEqual(["Bibel"]);
  });

  it("puts the shortest path first, a nested backup after it", () => {
    expect(
      findBibleFolders([
        "Backup/2026/Bibel/01 1. Mose",
        "Backup/2026/Bibel/66 Offenbarung",
        "Bibel/01 1. Mose",
        "Bibel/66 Offenbarung",
      ]),
    ).toEqual(["Bibel", "Backup/2026/Bibel"]);
  });

  it("does not take a folder with only some of the books", () => {
    expect(findBibleFolders(["Auszug/01 1. Mose"])).toEqual([]);
  });

  it("does not offer the vault root, which no folder setting can name", () => {
    expect(findBibleFolders(["01 1. Mose", "66 Offenbarung"])).toEqual([]);
  });
});
