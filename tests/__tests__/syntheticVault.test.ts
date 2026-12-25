import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { chapterPath, pathVariants, DEFAULT_BIBLE_FOLDER } from "../../src/core/pathResolver";
import { parseChapter } from "../../src/core/chapterParser";
import { findMentions } from "../../src/core/mentionScanner";
import { buildSyntheticVault, type SyntheticVaultInfo } from "./support/syntheticVault";

/**
 * The synthetic vault: the real structure, invented words.
 *
 * The suites that read every chapter and scan every note need a whole vault. The
 * real one holds copyrighted Bible text, which is not ours to commit, so
 * these suites ran only where that vault happened to be. This helper writes a
 * vault with the same paths, the same chapter format and the characters that
 * have broken things before, from invented text, so they can run everywhere.
 *
 * Every file it writes is read back with the production parser here: a
 * generator that drifts from the format fails first.
 */

let root: string;
let info: SyntheticVaultInfo;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "bsc-synthetic-"));
  info = buildSyntheticVault(root);
});

afterAll(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

/** Reads a chapter file, trying both Unicode spellings of its path. */
function readChapterFile(bookIndex: number, chapter: number): string {
  for (const variant of pathVariants(chapterPath(BIBLE_BOOKS[bookIndex], chapter))) {
    const path = join(root, variant);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  throw new Error(`no file for ${BIBLE_BOOKS[bookIndex].name} ${chapter}`);
}

describe("buildSyntheticVault — structure", () => {
  it("writes all 1189 chapters at their real paths, and nothing is missing", () => {
    expect(info.chapterFiles).toBe(1189);
    for (const [index, book] of BIBLE_BOOKS.entries()) {
      for (let chapter = 1; chapter <= book.chapters; chapter++) {
        expect(() => readChapterFile(index, chapter), `${book.name} ${chapter}`).not.toThrow();
      }
    }
  });

  it("writes the five single-chapter books as <Book>.md, with no chapter number", () => {
    const single = BIBLE_BOOKS.filter((book) => book.chapters === 1);
    expect(single.map((book) => book.name)).toEqual(["Obadja", "Philemon", "2. Johannes", "3. Johannes", "Judas"]);
    for (const book of single) {
      expect(chapterPath(book, 1)).toBe(`${DEFAULT_BIBLE_FOLDER}/${book.folder}/${book.name}.md`);
      expect(() => readChapterFile(BIBLE_BOOKS.indexOf(book), 1), book.name).not.toThrow();
    }
  });

  it("gives every file the format the production parser reads", () => {
    for (const [index, book] of BIBLE_BOOKS.entries()) {
      for (let chapter = 1; chapter <= book.chapters; chapter++) {
        const content = readChapterFile(index, chapter);
        const parsed = parseChapter(content);
        expect(parsed.verses.length, `${book.name} ${chapter}`).toBeGreaterThan(0);
        const numbers = parsed.verses.map((verse) => verse.number);
        expect(numbers, `${book.name} ${chapter} ascends`).toEqual([...numbers].sort((a, b) => a - b));
        for (const verse of parsed.verses) {
          expect(verse.text, "no line break inside a verse").not.toContain("\n");
          expect(verse.text, "no whitespace at the edges").toBe(verse.text.trim());
        }
      }
    }
  });

  it("counts the verses it wrote", () => {
    let counted = 0;
    for (const [index, book] of BIBLE_BOOKS.entries()) {
      for (let chapter = 1; chapter <= book.chapters; chapter++) {
        counted += parseChapter(readChapterFile(index, chapter)).verses.length;
      }
    }
    expect(counted).toBe(info.verseCount);
    expect(info.verseCount).toBeGreaterThan(20000);
  });
});

describe("buildSyntheticVault — the cases that have broken things", () => {
  it("has a verse with dotted letters in 1. Mose 49:14", () => {
    const verse = parseChapter(readChapterFile(0, 49)).byNumber.get(14)!;
    expect(verse.text).toMatch(/[ỊịẸẹ]/);
    expect(verse.text.length).toBeGreaterThanOrEqual(45);
  });

  it("uses dotted letters, umlauts and the German quotation marks elsewhere too", () => {
    let dotted = 0;
    let umlaut = 0;
    let quoted = 0;
    for (const [index, book] of BIBLE_BOOKS.entries()) {
      if (index % 9 !== 0) continue;
      for (let chapter = 1; chapter <= book.chapters; chapter++) {
        for (const verse of parseChapter(readChapterFile(index, chapter)).verses) {
          if (/[ỊịẸẹ]/.test(verse.text)) dotted++;
          if (/[äöüß]/.test(verse.text)) umlaut++;
          if (verse.text.includes("„")) quoted++;
        }
      }
    }
    expect(dotted).toBeGreaterThan(5);
    expect(umlaut).toBeGreaterThan(5);
    expect(quoted).toBeGreaterThan(5);
  });

  it("writes the Bible plain — no highlight markup anywhere", () => {
    for (const [index, book] of BIBLE_BOOKS.entries()) {
      for (let chapter = 1; chapter <= book.chapters; chapter++) {
        expect(readChapterFile(index, chapter), `${book.name} ${chapter}`).not.toContain("==");
      }
    }
  });

  it("has Psalm superscriptions in the file's own form: a `###### -` row with italic text", () => {
    expect(info.superscriptions.length).toBeGreaterThan(50);
    const content = readChapterFile(18, 23);
    const parsed = parseChapter(content);
    expect(parsed.superscription).not.toBeNull();
    expect(parsed.superscription!.text).toMatch(/^\*.+\*$/);
    expect(content).toContain("###### -");
    expect(info.superscriptions).toContainEqual({ book: "Psalm", chapter: 23 });
  });

  it("gives 1. Mose 49 33 verses, Psalm 23 six and Johannes 8 the verses 12 to 59", () => {
    expect(parseChapter(readChapterFile(0, 49)).verses).toHaveLength(33);
    expect(parseChapter(readChapterFile(18, 23)).verses.map((verse) => verse.number)).toEqual([1, 2, 3, 4, 5, 6]);
    const numbers = parseChapter(readChapterFile(42, 8)).verses.map((verse) => verse.number);
    expect(numbers[0]).toBe(12);
    expect(numbers[numbers.length - 1]).toBe(59);
    expect(numbers).toHaveLength(48);
  });

  it("makes Johannes 8 the only chapter that does not begin at verse 1", () => {
    const odd: string[] = [];
    for (const [index, book] of BIBLE_BOOKS.entries()) {
      for (let chapter = 1; chapter <= book.chapters; chapter++) {
        const numbers = parseChapter(readChapterFile(index, chapter)).verses.map((verse) => verse.number);
        if (numbers[0] !== 1) odd.push(`${book.name} ${chapter}`);
      }
    }
    expect(odd).toEqual(["Johannes 8"]);
  });

  it("writes the folders of books with an umlaut in decomposed Unicode, as macOS does", () => {
    expect(info.nfdFolders.length).toBeGreaterThanOrEqual(5);
    for (const folder of info.nfdFolders) {
      expect(folder).not.toBe(folder.normalize("NFC"));
    }
    const withUmlaut = BIBLE_BOOKS.filter((book) => /[äöüÄÖÜ]/.test(book.name));
    for (const book of withUmlaut) {
      expect(info.nfdFolders, book.name).toContain(book.folder.normalize("NFD"));
    }
  });
});

describe("buildSyntheticVault — notes outside the Bible folder", () => {
  /** Every note that is not a chapter file. */
  function notes(): { path: string; content: string }[] {
    const found: { path: string; content: string }[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        if (entry.startsWith(".")) continue;
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) walk(full);
        else if (entry.endsWith(".md")) found.push({ path: relative(root, full), content: readFileSync(full, "utf8") });
      }
    };
    walk(root);
    return found.filter(
      (note) => !note.path.normalize("NFC").startsWith(`${DEFAULT_BIBLE_FOLDER}/`),
    );
  }

  it("writes notes in more than one top folder, so the scan is not only over Notes/", () => {
    const found = notes();
    expect(found.length).toBe(info.noteCount);
    expect(found.length).toBeGreaterThan(10);
    const tops = new Set(found.map((note) => note.path.split("/")[0]));
    expect(tops.size).toBeGreaterThan(1);
    expect(tops.has("Notes")).toBe(true);
  });

  it("mentions Scripture in the spellings in use, every mention valid", () => {
    let total = 0;
    for (const note of notes()) {
      for (const mention of findMentions(note.content)) {
        total++;
        expect(mention.book.number).toBeGreaterThanOrEqual(1);
        expect(mention.chapter).toBeLessThanOrEqual(mention.book.chapters);
        expect(mention.endVerse).toBeGreaterThanOrEqual(mention.startVerse);
      }
    }
    expect(total).toBeGreaterThan(20);
  });
});

describe("buildSyntheticVault — determinism", () => {
  /** A digest of every relative path and every byte below a folder. */
  function digest(folder: string): string {
    const hash = createHash("sha256");
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir).sort()) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) walk(full);
        else hash.update(relative(folder, full)).update(readFileSync(full));
      }
    };
    walk(folder);
    return hash.digest("hex");
  }

  it("gives identical bytes on every run", () => {
    const second = mkdtempSync(join(tmpdir(), "bsc-synthetic-again-"));
    try {
      buildSyntheticVault(second);
      expect(digest(second)).toBe(digest(root));
    } finally {
      rmSync(second, { recursive: true, force: true });
    }
  });
});
