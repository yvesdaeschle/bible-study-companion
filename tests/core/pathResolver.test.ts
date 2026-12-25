import { describe, it, expect } from "vitest";
import {
  chapterPath,
  chapterFileName,
  normalizePath,
  pathVariants,
  isInsideBibleFolder,
  DEFAULT_BIBLE_FOLDER,
  isInsideExcludedFolder,
  topFolder,
  coveringFolder,
  samePath,
} from "../../src/core/pathResolver";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";

const book = (num: number) => BIBLE_BOOKS[num - 1];

describe("chapterFileName", () => {
  it("appends the chapter number for multi-chapter books", () => {
    expect(chapterFileName(book(1), 49)).toBe("1. Mose 49.md");
    expect(chapterFileName(book(40), 24)).toBe("Matthäus 24.md");
    expect(chapterFileName(book(19), 150)).toBe("Psalm 150.md");
  });

  it("omits it for single-chapter books", () => {
    // The vault holds "Obadja.md", not "Obadja 1.md" — without this special
    // case five books are simply unreachable.
    expect(chapterFileName(book(31), 1)).toBe("Obadja.md");
    expect(chapterFileName(book(57), 1)).toBe("Philemon.md");
    expect(chapterFileName(book(63), 1)).toBe("2. Johannes.md");
    expect(chapterFileName(book(64), 1)).toBe("3. Johannes.md");
    expect(chapterFileName(book(65), 1)).toBe("Judas.md");
  });

  it("concerns exactly these five books", () => {
    const einkapitlig = BIBLE_BOOKS.filter((b) => b.chapters === 1).map((b) => b.number);
    expect(einkapitlig).toEqual([31, 57, 63, 64, 65]);
  });

  it("rejects chapters outside the book", () => {
    expect(() => chapterFileName(book(1), 51)).toThrow(RangeError);
    expect(() => chapterFileName(book(1), 0)).toThrow(RangeError);
    expect(() => chapterFileName(book(31), 2)).toThrow(RangeError);
    expect(() => chapterFileName(book(1), 1.5)).toThrow(RangeError);
  });

  it("names book and chapter count in the error message", () => {
    expect(() => chapterFileName(book(31), 2)).toThrow(/Obadja hat 1 Kapitel/);
  });
});

describe("chapterPath", () => {
  it("assembles folder, book folder and file", () => {
    expect(chapterPath(book(1), 49)).toBe("_System/Bibel/01 1. Mose/1. Mose 49.md");
    expect(chapterPath(book(40), 24)).toBe("_System/Bibel/40 Matthäus/Matthäus 24.md");
  });

  it("uses the special case in the full path too", () => {
    expect(chapterPath(book(31), 1)).toBe("_System/Bibel/31 Obadja/Obadja.md");
    expect(chapterPath(book(57), 1)).toBe("_System/Bibel/57 Philemon/Philemon.md");
  });

  it("accepts a different Bible folder", () => {
    expect(chapterPath(book(1), 1, "Bibel")).toBe("Bibel/01 1. Mose/1. Mose 1.md");
  });

  it("tolerates a trailing slash on the folder", () => {
    expect(chapterPath(book(1), 1, "_System/Bibel/")).toBe(chapterPath(book(1), 1));
    expect(chapterPath(book(1), 1, "_System/Bibel///")).toBe(chapterPath(book(1), 1));
  });

  it("returns paths in NFC", () => {
    const path = chapterPath(book(11), 8);
    expect(path).toBe(path.normalize("NFC"));
    expect(path).toContain("1. Könige");
  });

  it("produces a path for all 66 books", () => {
    const error: string[] = [];
    for (const b of BIBLE_BOOKS) {
      try {
        const path = chapterPath(b, 1);
        if (!path.endsWith(".md")) error.push(`${b.name}: ${path}`);
      } catch (e) {
        error.push(`${b.name}: ${String(e)}`);
      }
    }
    expect(error).toEqual([]);
  });
});

describe("Unicode normalisation", () => {
  const nfc = "_System/Bibel/11 1. Könige/1. Könige 8.md".normalize("NFC");
  const nfd = nfc.normalize("NFD");

  it("really does tell the two spellings apart", () => {
    // Proves the test checks something: the raw strings are unequal.
    expect(nfc).not.toBe(nfd);
    expect(nfc.length).toBeLessThan(nfd.length);
  });

  it("reduces both to the same form", () => {
    expect(normalizePath(nfd)).toBe(normalizePath(nfc));
  });

  it("offers both spellings for lookup", () => {
    const variants = pathVariants(nfc);
    expect(variants).toHaveLength(2);
    expect(variants).toContain(nfc);
    expect(variants).toContain(nfd);
  });

  it("returns only one variant for paths with no umlaut", () => {
    const without = "_System/Bibel/01 1. Mose/1. Mose 1.md";
    expect(pathVariants(without)).toEqual([without]);
  });

  it("returns both variants for every book with an umlaut", () => {
    const withUmlaut = BIBLE_BOOKS.filter((b) => /[äöüÄÖÜ]/.test(b.name));
    expect(withUmlaut.length).toBeGreaterThan(0);
    for (const b of withUmlaut) {
      expect(pathVariants(chapterPath(b, 1))).toHaveLength(2);
    }
  });
});

describe("isInsideBibleFolder", () => {
  it("recognises Bible files", () => {
    expect(isInsideBibleFolder("_System/Bibel/01 1. Mose/1. Mose 1.md")).toBe(true);
  });

  it("recognises ordinary notes as not belonging", () => {
    expect(isInsideBibleFolder("Notes/Issachar war bereit.md")).toBe(false);
    expect(isInsideBibleFolder("Resources/Files/bild.png")).toBe(false);
  });

  it("is not fooled by similar prefixes", () => {
    expect(isInsideBibleFolder("_System/Bibelstudium/x.md")).toBe(false);
    expect(isInsideBibleFolder(DEFAULT_BIBLE_FOLDER)).toBe(false);
  });

  it("applies to NFD paths too", () => {
    const nfd = "_System/Bibel/11 1. Könige/1. Könige 8.md".normalize("NFD");
    expect(isInsideBibleFolder(nfd)).toBe(true);
  });
});

describe("isInsideExcludedFolder", () => {
  it("matches the file in the folder itself", () => {
    expect(isInsideExcludedFolder("_Archive/alt.md", ["_Archive"])).toBe(true);
  });

  it("matches at any depth beneath", () => {
    expect(isInsideExcludedFolder("_Archive/OneNote/2022/x.md", ["_Archive"])).toBe(true);
  });

  it("leaves everything outside alone", () => {
    expect(isInsideExcludedFolder("Notes/x.md", ["_Archive"])).toBe(false);
  });

  it("compares folder by folder, not as a string prefix", () => {
    // "_Archiv" must not take "_Archivierung" along with it.
    expect(isInsideExcludedFolder("_Archivierung/x.md", ["_Archiv"])).toBe(false);
  });

  it("checks every entry", () => {
    expect(isInsideExcludedFolder("Vorlagen/x.md", ["_Archive", "Vorlagen"])).toBe(true);
  });

  it("skips empty entries instead of excluding the whole vault", () => {
    expect(isInsideExcludedFolder("Notes/x.md", ["", "   ", "/"])).toBe(false);
  });

  it("tolerates leading and trailing slashes", () => {
    expect(isInsideExcludedFolder("_Archive/x.md", ["/_Archive/"])).toBe(true);
  });

  it("also finds folders with an umlaut in decomposed form", () => {
    const nfd = "Archiv-Übung".normalize("NFD");
    expect(isInsideExcludedFolder(`${nfd}/x.md`, ["Archiv-Übung"])).toBe(true);
  });

  it("always returns false for an empty list", () => {
    expect(isInsideExcludedFolder("egal.md", [])).toBe(false);
  });
});

describe("obersterOrdner", () => {
  it("returns the first path segment", () => {
    expect(topFolder("_Archive/OneNoteImport/Notizen/a.md")).toBe("_Archive");
  });

  it("returns null for a file at the root", () => {
    expect(topFolder("a.md")).toBe(null);
  });

  it("normalises the Unicode spelling", () => {
    expect(topFolder("Bücher/a.md".normalize("NFD"))).toBe("Bücher".normalize("NFC"));
  });
});

/*
 * The „Ordner von der Erwähnungssuche ausnehmen" setting is the one you need
 * first in a vault that has grown — and it ships empty. One import can drown
 * out the few references from actual study (see the README), and nothing said
 * there was a switch for it.
 */
describe("ueberdeckenderOrdner", () => {
  const fromArchive = (n: number) =>
    Array.from({ length: n }, (_, i) => `_Archive/OneNoteImport/n${i}.md`);
  const fromNotes = (n: number) => Array.from({ length: n }, (_, i) => `Notes/n${i}.md`);

  it("reports the folder supplying the majority", () => {
    const match = coveringFolder([...fromArchive(18), ...fromNotes(2)]);
    expect(match).toEqual({ folder: "_Archive", share: 18, total: 20 });
  });

  it("stays quiet with few hits, even when all come from one folder", () => {
    expect(coveringFolder(fromArchive(5))).toBe(null);
  });

  it("stays quiet when the hits are spread out", () => {
    expect(coveringFolder([...fromArchive(10), ...fromNotes(10)])).toBe(null);
  });

  it("takes the largest when several folders are involved", () => {
    const match = coveringFolder([
      ...fromArchive(15),
      ...fromNotes(3),
      "Vorlagen/a.md",
      "Vorlagen/b.md",
    ]);
    expect(match?.folder).toBe("_Archive");
    expect(match?.total).toBe(20);
  });

  it("skips files at the root instead of counting them into a folder", () => {
    expect(coveringFolder(Array.from({ length: 12 }, (_, i) => `n${i}.md`))).toBe(null);
  });

  it("returns null when the dominant folder is in the ignoredFolders list", () => {
    const hits = [...fromArchive(18), ...fromNotes(2)];
    expect(coveringFolder(hits, 8, 0.6, ["_Archive"])).toBe(null);
  });

  it("still reports the dominant folder if only unrelated folders are ignored", () => {
    const hits = [...fromArchive(18), ...fromNotes(2)];
    const match = coveringFolder(hits, 8, 0.6, ["Notes", "Aufzeichnungen"]);
    expect(match).toEqual({ folder: "_Archive", share: 18, total: 20 });
  });
});

describe("samePath", () => {
  it("treats the composed and decomposed spelling of one path as equal", () => {
    expect(samePath("Notizen/Könige.md".normalize("NFC"), "Notizen/Könige.md".normalize("NFD"))).toBe(true);
  });

  it("tells different paths apart", () => {
    expect(samePath("Notizen/a.md", "Notizen/b.md")).toBe(false);
    expect(samePath("Notizen/a.md", "notizen/a.md")).toBe(false);
  });

  it("holds for equal strings, and never for a missing path", () => {
    expect(samePath("Notizen/a.md", "Notizen/a.md")).toBe(true);
    expect(samePath(undefined, "Notizen/a.md")).toBe(false);
    expect(samePath(null, undefined)).toBe(false);
  });
});

describe("chapterOfPath — back from a chapter file to the reader", () => {
  it("reads book and chapter from a chapter file, in either Unicode spelling", async () => {
    const { chapterOfPath } = await import("../../src/core/pathResolver");
    const at = (path: string, folder?: string) => {
      const hit = chapterOfPath(path, folder);
      return hit ? `${hit.book.name} ${hit.chapter}` : null;
    };
    expect(at("_System/Bibel/19 Psalm/Psalm 119.md")).toBe("Psalm 119");
    expect(at("Resources/Bibel/31 Obadja/Obadja.md", "Resources/Bibel")).toBe("Obadja 1");
    expect(at("_System/Bibel/11 1. Könige/1. Könige 8.md".normalize("NFD"))).toBe("1. Könige 8");
    expect(at("_System/Bibel/19 Psalm/Psalm 151.md")).toBeNull();
    expect(at("Notes/Psalm 23.md")).toBeNull();
    expect(at("_System/Bibel/19 Psalm/Notizen/Psalm 23.md")).toBeNull();
  });
});
