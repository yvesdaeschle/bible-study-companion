import { describe, it, expect } from "vitest";
import { TFile } from "obsidian";
import {
  scanVaultForPipes,
  applyPipeMigration,
  scanVaultForWikiLinks,
  applyWikiLinkConversion,
  isConvertibleNote,
} from "../../src/obsidian/pipeMigrationRunner";

/**
 * The vault-wide pass for the pipe aliases.
 *
 * Before, the new content was computed while checking and written out with
 * `vault.modify` after the prompt. Any amount of time sits between the two —
 * and whatever was written into a note in that gap was gone afterwards. That
 * is exactly what the cases here check.
 */

const BIBLE_FOLDER = "_System/Bibel";

function vault(files: Record<string, string>) {
  const contents = new Map(Object.entries(files));
  const readWithRead: string[] = [];

  const alsTFile = (path: string): TFile => {
    const file = new TFile();
    file.path = path;
    file.basename = path.split("/").pop()?.replace(/\.md$/, "") ?? path;
    return file;
  };

  return {
    content: (path: string) => contents.get(path),
    /** Was from aussen written wurde, während die Rückfrage offenstand. */
    writeFromOutside: (path: string, updated: string) => contents.set(path, updated),
    deleteBtn: (path: string) => contents.delete(path),
    readWithRead,
    app: {
      vault: {
        getMarkdownFiles: () => [...contents.keys()].map(alsTFile),
        getAbstractFileByPath: (path: string) =>
          contents.has(path) ? alsTFile(path) : null,
        cachedRead: (file: TFile) => Promise.resolve(contents.get(file.path) ?? ""),
        // Must not be needed for this pass at all.
        read: (file: TFile) => {
          readWithRead.push(file.path);
          return Promise.resolve(contents.get(file.path) ?? "");
        },
        // Like Obsidian's vault.process: the callback sees the current state.
        process: async (file: TFile, fn: (d: string) => string) => {
          const updated = fn(contents.get(file.path) ?? "");
          contents.set(file.path, updated);
          return updated;
        },
      },
    } as any,
  };
}

describe("scanVaultForPipes", () => {
  it("finds links with no alias and leaves the Bible folder out", async () => {
    const v = vault({
      "Notes/Studium.md": "Siehe [[1. Mose 49#14]] und [[Epheser 4]].",
      "Notes/Fertig.md": "Schon formatiert: [[1. Mose 49#14|1Mo 49:14]].",
      // Die Navigationszeile der Kapiteldatei ist bewusst without Alias applied.
      "_System/Bibel/01 1. Mose/1. Mose 49.md": "[[1. Mose 48]] | [[1. Mose 50]]",
    });

    const hit = await scanVaultForPipes(v.app, BIBLE_FOLDER);

    expect(hit.total).toBe(2);
    expect(hit.affected.map((b) => b.path)).toEqual(["Notes/Studium.md"]);
  });

  it("reads from the cache, not from disk", async () => {
    const v = vault({ "Notes/A.md": "[[Epheser 4]]", "Notes/B.md": "nichts" });

    await scanVaultForPipes(v.app, BIBLE_FOLDER);

    // `vault.read` would hit the disk for every note in the vault — with a few
    // thousand notes Obsidian stalls on it.
    expect(v.readWithRead).toEqual([]);
  });
});

describe("applyPipeMigration — another change between check and write", () => {
  it("does not overwrite a paragraph added meanwhile", async () => {
    const v = vault({ "Notes/Studium.md": "Siehe [[1. Mose 49#14]]." });

    const hit = await scanVaultForPipes(v.app, BIBLE_FOLDER);
    expect(hit.total).toBe(1);

    // The prompt is open. Syncthing, a second window or the user themselves
    // writes into the same note.
    v.writeFromOutside(
      "Notes/Studium.md",
      "Siehe [[1. Mose 49#14]].\n\nNeuer Absatz vom Nutzer.",
    );

    const result = await applyPipeMigration(v.app, hit);

    const after2 = v.content("Notes/Studium.md");
    expect(after2).toContain("[[1. Mose 49#14|1Mo 49:14]]");
    // That is the point: the other paragraph is still there.
    expect(after2).toContain("Neuer Absatz vom Nutzer.");
    expect(result.written).toBe(1);
    expect(result.skipped).toEqual([]);
  });

  it("skips a note formatted meanwhile and reports it", async () => {
    const v = vault({ "Notes/Studium.md": "Siehe [[1. Mose 49#14]]." });
    const hit = await scanVaultForPipes(v.app, BIBLE_FOLDER);

    v.writeFromOutside("Notes/Studium.md", "Siehe [[1. Mose 49#14|1Mo 49:14]].");

    const result = await applyPipeMigration(v.app, hit);

    expect(result.written).toBe(0);
    expect(result.files).toBe(0);
    expect(result.skipped).toEqual(["Notes/Studium.md"]);
  });

  it("skips a note deleted meanwhile instead of failing", async () => {
    const v = vault({
      "Notes/Weg.md": "Siehe [[Epheser 4]].",
      "Notes/Bleibt.md": "Siehe [[Epheser 4]].",
    });
    const hit = await scanVaultForPipes(v.app, BIBLE_FOLDER);
    expect(hit.affected).toHaveLength(2);

    v.deleteBtn("Notes/Weg.md");

    const result = await applyPipeMigration(v.app, hit);

    expect(result.skipped).toEqual(["Notes/Weg.md"]);
    expect(result.files).toBe(1);
    expect(v.content("Notes/Bleibt.md")).toBe("Siehe [[Epheser 4|Eph 4]].");
  });

  it("counts the write's replacements, not the check's", async () => {
    const v = vault({ "Notes/Studium.md": "[[Epheser 4]] und [[Epheser 5]]" });
    const hit = await scanVaultForPipes(v.app, BIBLE_FOLDER);
    expect(hit.total).toBe(2);

    // One of the two links disappears before confirmation.
    v.writeFromOutside("Notes/Studium.md", "[[Epheser 4]]");

    const result = await applyPipeMigration(v.app, hit);

    expect(result.written).toBe(1);
    expect(v.content("Notes/Studium.md")).toBe("[[Epheser 4|Eph 4]]");
  });
});

describe("wiki-link conversion across the vault", () => {
  const FOLDERS = {
    bibleFolder: BIBLE_FOLDER,
    excludedFolders: ["Archiv"],
  };

  it("leaves the Bible folder and excluded folders out", async () => {
    const v = vault({
      "Notes/Vortrag.md": "Siehe Joh 3:16 und 1Mo 49:33-50:2.",
      "_System/Bibel/43 Johannes/Johannes 3.md": "###### 16\nJoh 3:16 im Bibeltext",
      "Archiv/Alt.md": "Joh 3:16",
      "Notes/Fertig.md": "[[Johannes 3#16|Joh 3:16]]",
    });

    const scan = await scanVaultForWikiLinks(v.app, FOLDERS);

    expect(scan.total).toBe(2);
    expect(scan.affected.map((a) => a.path)).toEqual(["Notes/Vortrag.md"]);
    expect(scan.examples).toEqual([
      { path: "Notes/Vortrag.md", line: 1, original: "Joh 3:16", replacement: "[[Johannes 3#16|Joh 3:16]]" },
      {
        path: "Notes/Vortrag.md",
        line: 1,
        original: "1Mo 49:33-50:2",
        replacement: "[[1. Mose 49#33|1Mo 49:33-50:2]]",
      },
    ]);
    expect(v.readWithRead).toEqual([]);
    expect(isConvertibleNote("Archiv/Unterordner/x.md", FOLDERS)).toBe(false);
    expect(isConvertibleNote("Notes/x.md", FOLDERS)).toBe(true);
  });

  it("writes against the current wording and reports what was skipped", async () => {
    const v = vault({
      "Notes/A.md": "Joh 3:16",
      "Notes/B.md": "Ps 23:1",
      "Notes/C.md": "Mt 24:14",
    });
    const scan = await scanVaultForWikiLinks(v.app, FOLDERS);

    // While the prompt is open: A gets a new line, B is converted elsewhere, C is deleted.
    v.writeFromOutside("Notes/A.md", "Neu dazugeschrieben.\nJoh 3:16");
    v.writeFromOutside("Notes/B.md", "[[Psalm 23#1|Ps 23:1]]");
    v.deleteBtn("Notes/C.md");

    const result = await applyWikiLinkConversion(v.app, scan);

    expect(v.content("Notes/A.md")).toBe("Neu dazugeschrieben.\n[[Johannes 3#16|Joh 3:16]]");
    expect(result).toEqual({ written: 1, files: 1, skipped: ["Notes/B.md", "Notes/C.md"] });
  });
});
