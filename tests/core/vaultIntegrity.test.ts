import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { chapterPath, pathVariants } from "../../src/core/pathResolver";
import { parseChapter } from "../../src/core/chapterParser";
import { buildChapterViewModel } from "../../src/core/chapterViewModel";
import { vaultTargets } from "../__tests__/support/vaultTargets";

/**
 * Checks the core's assumptions against a whole vault.
 *
 * Every other test works with invented examples and can therefore only confirm
 * that the code does what was intended. This one checks whether the intention
 * matches reality — that is exactly how the single-chapter special case
 * surfaced in the prototype.
 *
 * It runs on the synthetic vault always (real paths, the real chapter format,
 * invented words) and on a real vault as well when `VAULT_PATH` names one.
 * What only the real text can show — the wording of a superscription — sits in
 * a group at the end that runs only there.
 */

const targets = vaultTargets();

/** Reads a vault file, trying both Unicode spellings. */
function readVault(vault: string, relativePath: string): string | null {
  for (const variant of pathVariants(relativePath)) {
    const path = join(vault, variant);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  return null;
}

describe.each(targets)("The core against a vault ($name)", (target) => {
  const readVaultFile = (path: string) => readVault(target.root, path);

  it("finds the Bible folder", () => {
    const folder = join(target.root, target.bibleFolder);
    expect(existsSync(folder), `${folder} not found`).toBe(true);
  });

  it("resolves the first chapter for all 66 books", () => {
    const missing = BIBLE_BOOKS.filter((b) => readVaultFile(chapterPath(b, 1, target.bibleFolder)) === null).map(
      (b) => `${b.number} ${b.name} → ${chapterPath(b, 1, target.bibleFolder)}`,
    );
    expect(missing, "these books are unreachable through the resolved path").toEqual([]);
  });

  it("resolves every single one of the 1189 chapters", () => {
    const missing: string[] = [];
    for (const b of BIBLE_BOOKS) {
      for (let k = 1; k <= b.chapters; k++) {
        if (readVaultFile(chapterPath(b, k, target.bibleFolder)) === null) missing.push(`${b.name} ${k}`);
      }
    }
    expect(missing.slice(0, 20), `${missing.length} chapters missing`).toEqual([]);
  });

  it("reaches single-chapter books through the file with no chapter number", () => {
    for (const b of BIBLE_BOOKS.filter((x) => x.chapters === 1)) {
      const path = chapterPath(b, 1, target.bibleFolder);
      expect(path, b.name).toBe(`${target.bibleFolder}/${b.folder}/${b.name}.md`);
      expect(readVaultFile(path), `${b.name} not readable`).not.toBeNull();
    }
  });

  it("reaches books with an umlaut in the name", () => {
    // macOS stores them in NFD; an NFC path alone would match nothing.
    const withUmlaut = BIBLE_BOOKS.filter((b) => /[äöüÄÖÜ]/.test(b.name));
    expect(withUmlaut.length).toBeGreaterThanOrEqual(5);
    for (const b of withUmlaut) {
      expect(readVaultFile(chapterPath(b, 1, target.bibleFolder)), b.name).not.toBeNull();
    }
  });
});

describe.each(targets)("The chapter parser against chapter files ($name)", (target) => {
  const readVaultFile = (path: string) => readVault(target.root, path);

  it("reads 1. Mose 49 with 33 verses", () => {
    const content = readVaultFile(chapterPath(BIBLE_BOOKS[0], 49, target.bibleFolder))!;
    const chapter = parseChapter(content);
    expect(chapter.verses).toHaveLength(33);
    expect(chapter.verses.at(-1)?.number).toBe(33);
  });

  it("keeps the dotted letter of 1. Mose 49:14 intact through the parser", () => {
    const content = readVaultFile(chapterPath(BIBLE_BOOKS[0], 49, target.bibleFolder))!;
    const text = parseChapter(content).byNumber.get(14)?.text ?? "";
    // A name with a dotted letter (`Ị`, `Ẹ`) is two code points; the parser must hand it on whole.
    const word = /\S*[ỊịẸẹ]\S*/.exec(text)?.[0];
    expect(word, "verse 14 has a word with a dotted letter").toBeDefined();
    expect(content).toContain(word!);
  });

  it("finds verses 1 to n without gaps in every chapter checked", () => {
    const sample = [
      [1, 1],
      [1, 49],
      [19, 23],
      [40, 24],
      [43, 3],
      [66, 22],
    ] as const;

    const error: string[] = [];
    for (const [bookNo, chapterNo] of sample) {
      const book = BIBLE_BOOKS[bookNo - 1];
      const content = readVaultFile(chapterPath(book, chapterNo, target.bibleFolder));
      if (content === null) {
        error.push(`${book.name} ${chapterNo}: file missing`);
        continue;
      }
      const chapter = parseChapter(content);
      const numbers = chapter.verses.map((v) => v.number);
      const expected = [...Array(numbers.length)].map((_, i) => i + 1);
      if (JSON.stringify(numbers) !== JSON.stringify(expected)) {
        error.push(`${book.name} ${chapterNo}: ${numbers.slice(0, 5).join(",")}…`);
      }
    }
    expect(error).toEqual([]);
  });

  it("returns at least one verse for every chapter", () => {
    const empty: string[] = [];
    for (const b of BIBLE_BOOKS) {
      for (let k = 1; k <= b.chapters; k++) {
        const content = readVaultFile(chapterPath(b, k, target.bibleFolder));
        if (content === null) continue;
        if (parseChapter(content).verses.length === 0) empty.push(`${b.name} ${k}`);
      }
    }
    expect(empty.slice(0, 20), `${empty.length} chapters without a recognised verse`).toEqual([]);
  });
});

/**
 * The superscriptions against the real vault.
 *
 * Invented examples can only confirm that the parser does what was intended.
 * The question here is whether the intention matches reality: how many chapters
 * carry a superscription, what it looks like, and above all that no verse is
 * affected by it.
 */
describe.each(targets)("Superscriptions against chapter files ($name)", (target) => {
  const readVaultFile = (path: string) => readVault(target.root, path);

  /** Every chapter with a superscription, read once. */
  function withSuperscription() {
    const result: { book: string; chapter: number; text: string; plainText: string }[] = [];
    for (const b of BIBLE_BOOKS) {
      for (let k = 1; k <= b.chapters; k++) {
        const content = readVaultFile(chapterPath(b, k, target.bibleFolder));
        if (content === null) continue;
        const parsed = parseChapter(content);
        if (!parsed.superscription) continue;
        result.push({
          book: b.name,
          chapter: k,
          text: parsed.superscription.text,
          plainText: buildChapterViewModel(b, k, content).superscription ?? "",
        });
      }
    }
    return result;
  }

  it("finds every chapter that has a superscription, and no other", () => {
    const found = withSuperscription();
    const perBook = new Map<string, number>();
    for (const entry of found) perBook.set(entry.book, (perBook.get(entry.book) ?? 0) + 1);
    console.log(
      `Superscriptions: ${found.length} — ` +
        [...perBook.entries()].map(([b, n]) => `${b}: ${n}`).join(", "),
    );
    // The real vault has 118, all in Psalm; the synthetic one says how many it wrote.
    expect(found).toHaveLength(target.superscriptions.total);
    for (const [book, count] of Object.entries(target.superscriptions.perBook)) {
      expect(perBook.get(book), book).toBe(count);
    }
  });

  it("delivers each of them without asterisks and not empty", () => {
    const odd: string[] = [];
    for (const entry of withSuperscription()) {
      if (!entry.plainText) odd.push(`${entry.book} ${entry.chapter}: empty`);
      if (entry.plainText.startsWith("*") || entry.plainText.endsWith("*")) {
        odd.push(`${entry.book} ${entry.chapter}: asterisk left — ${entry.plainText.slice(0, 40)}`);
      }
    }
    expect(odd.slice(0, 10)).toEqual([]);
  });

  it("knows Psalm 23 with a superscription and its six verses", () => {
    const content = readVaultFile(chapterPath(BIBLE_BOOKS[18], 23, target.bibleFolder))!;
    const model = buildChapterViewModel(BIBLE_BOOKS[18], 23, content);
    expect(model.superscription, "the superscription reaches the view model").toBeTruthy();
    expect(model.verses.map((v) => v.number)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("takes nothing from any verse and adds nothing to any", () => {
    /*
     * The decisive check. The superscription is collected together with the
     * verses so that the block boundaries come out right — had anything slipped
     * there, a verse would carry its neighbour's text.
     */
    const errors: string[] = [];
    let verses = 0;
    for (const b of BIBLE_BOOKS) {
      for (let k = 1; k <= b.chapters; k++) {
        const content = readVaultFile(chapterPath(b, k, target.bibleFolder));
        if (content === null) continue;
        const parsed = parseChapter(content);
        for (const verse of parsed.verses) {
          verses++;
          // The plugin draws the verse text as it stands: highlight markup would show up literally.
          if (verse.text.includes("==")) {
            errors.push(`${b.name} ${k}:${verse.number}: highlight markup in the Bible text`);
          }
          if (verse.text.startsWith("###### ")) {
            errors.push(`${b.name} ${k}:${verse.number}: superscription inside the verse text`);
          }
          if (!Number.isInteger(verse.number) || verse.number < 1) {
            errors.push(`${b.name} ${k}: invalid verse number ${verse.number}`);
          }
        }
        /*
         * Verse numbers run upwards, without repetition.
         *
         * Deliberately not „from 1 to n“: in some translations Johannes 8 begins
         * at verse 12 (7:53–8:11 omitted), so the chapter runs 12–59. The
         * stronger claim would be false — not the file.
         */
        const numbers = parsed.verses.map((v) => v.number);
        for (let i = 1; i < numbers.length; i++) {
          if (numbers[i] <= numbers[i - 1]) {
            errors.push(`${b.name} ${k}: verse sequence jumps back at ${numbers[i - 1]} → ${numbers[i]}`);
            break;
          }
        }
      }
    }
    console.log(`verses checked: ${verses}`);
    expect(errors.slice(0, 10)).toEqual([]);
    expect(verses).toBeGreaterThan(target.minVerses);
  }, 120000);
});

/**
 * Johannes 8 begins at verse 12.
 *
 * Johannes 7:53–8:11 is omitted in some translations, so Johannes 8 may start
 * at verse 12. Recorded here so verse-gap assumptions are not „fixed“ as a
 * data error.
 */
describe.each(targets)("Chapters that do not begin at verse 1 ($name)", (target) => {
  const readVaultFile = (path: string) => readVault(target.root, path);

  it("knows Johannes 8 with verses 12 to 59", () => {
    const johannes = BIBLE_BOOKS[42];
    expect(johannes.name).toBe("Johannes");
    const parsed = parseChapter(readVaultFile(chapterPath(johannes, 8, target.bibleFolder))!);
    const numbers = parsed.verses.map((v) => v.number);
    expect(numbers[0]).toBe(12);
    expect(numbers[numbers.length - 1]).toBe(59);
    expect(numbers).toHaveLength(48);
  });

  it("and it is the only one in the whole Bible", () => {
    const odd: string[] = [];
    for (const b of BIBLE_BOOKS) {
      for (let k = 1; k <= b.chapters; k++) {
        const content = readVaultFile(chapterPath(b, k, target.bibleFolder));
        if (content === null) continue;
        const numbers = parseChapter(content).verses.map((v) => v.number);
        if (numbers.length && numbers[0] !== 1) odd.push(`${b.name} ${k} from verse ${numbers[0]}`);
      }
    }
    console.log(`chapters not starting at verse 1: ${odd.join(", ") || "none"}`);
    expect(odd).toEqual(["Johannes 8 from verse 12"]);
  }, 120000);
});

/**
 * What only the real text can show. Runs only where `VAULT_PATH` names a vault:
 * the wording of a superscription is the translation's, and the synthetic
 * vault invents its own.
 */
describe.each(targets.filter((target) => target.real))("The real text's wording ($name)", (target) => {
  it("reads Psalm 23's superscription as the translation words it", () => {
    const content = readVault(target.root, chapterPath(BIBLE_BOOKS[18], 23, target.bibleFolder))!;
    expect(buildChapterViewModel(BIBLE_BOOKS[18], 23, content).superscription).toBe("Ein Musikstück von David.");
  });
});
