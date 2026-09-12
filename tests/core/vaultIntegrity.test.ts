import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { chapterPath, pathVariants } from "../../src/core/pathResolver";
import { parseChapter, lastVerseNumber } from "../../src/core/chapterParser";
import { plain } from "../../src/core/highlightCodec";
import { applyHighlight, removeHighlight, replaceVerseText } from "../../src/core/highlightOps";
import { HIGHLIGHT_COLORS } from "../../src/core/types";
import { newHighlightIndex, schonMarkiert } from "../__tests__/support/highlights";

/**
 * Checks the core's assumptions against the real vault.
 *
 * Every other test works with invented examples and can therefore only confirm
 * that the code does what was intended. This one checks whether the intention
 * matches reality — that is exactly how the single-chapter special case
 * surfaced in the prototype.
 *
 * Without a vault it skips itself so the suite stays runnable elsewhere.
 * Another location: VAULT_PATH=/path/to/vault npm test
 */

const VAULT = process.env.VAULT_PATH ?? "/Users/yves/Documents/Notes";
const BIBLE_FOLDER = join(VAULT, "Resources/Bibel");
const existing = existsSync(BIBLE_FOLDER);

/** Reads a vault file, trying both Unicode spellings. */
function readVaultFile(relativerPfad: string): string | null {
  for (const variante of pathVariants(relativerPfad)) {
    const absolut = join(VAULT, variante);
    if (existsSync(absolut)) return readFileSync(absolut, "utf8");
  }
  return null;
}

describe.skipIf(!existing)("Kern gegen echten Vault", () => {
  it("findet den Bibelordner", () => {
    expect(existing, `${BIBLE_FOLDER} nicht gefunden`).toBe(true);
  });

  it("löst für alle 66 Bücher das erste Kapitel auf", () => {
    const missing = BIBLE_BOOKS.filter((b) => readVaultFile(chapterPath(b, 1)) === null).map(
      (b) => `${b.number} ${b.name} → ${chapterPath(b, 1)}`,
    );
    expect(missing, "Diese Bücher sind über den aufgelösten Pfad nicht erreichbar").toEqual([]);
  });

  it("löst jedes einzelne der 1189 Kapitel auf", () => {
    const missing: string[] = [];
    for (const b of BIBLE_BOOKS) {
      for (let k = 1; k <= b.chapters; k++) {
        if (readVaultFile(chapterPath(b, k)) === null) missing.push(`${b.name} ${k}`);
      }
    }
    expect(missing.slice(0, 20), `${missing.length} Kapitel fehlen`).toEqual([]);
  });

  it("erreicht Einkapitel-Bücher über die Datei ohne Kapitelnummer", () => {
    for (const b of BIBLE_BOOKS.filter((x) => x.chapters === 1)) {
      const path = chapterPath(b, 1);
      expect(path, b.name).toBe(`Resources/Bibel/${b.folder}/${b.name}.md`);
      expect(readVaultFile(path), `${b.name} nicht lesbar`).not.toBeNull();
    }
  });

  it("erreicht Bücher mit Umlaut im Namen", () => {
    // The vault stores them in NFD; an NFC path alone would match nothing.
    const withUmlaut = BIBLE_BOOKS.filter((b) => /[äöüÄÖÜ]/.test(b.name));
    expect(withUmlaut.length).toBeGreaterThanOrEqual(5);
    for (const b of withUmlaut) {
      expect(readVaultFile(chapterPath(b, 1)), b.name).not.toBeNull();
    }
  });
});

describe.skipIf(!existing)("Kapitelparser gegen echte Dateien", () => {
  it("liest 1. Mose 49 mit 33 Versen", () => {
    const content = readVaultFile(chapterPath(BIBLE_BOOKS[0], 49))!;
    const chapter = parseChapter(content);
    expect(chapter.verses).toHaveLength(33);
    expect(lastVerseNumber(chapter)).toBe(33);
  });

  it("liest den bekannten Wortlaut von 1. Mose 49:14", () => {
    const content = readVaultFile(chapterPath(BIBLE_BOOKS[0], 49))!;
    const verse = parseChapter(content).byNumber.get(14);
    expect(plain(verse?.text ?? "")).toBe(
      "Ịssachar ist ein Esel mit starken Knochen, der sich zwischen den beiden Satteltaschen hinlegt.",
    );
  });

  it("findet in jedem geprüften Kapitel lückenlos Vers 1 bis n", () => {
    const stichprobe = [
      [1, 1],
      [1, 49],
      [19, 23],
      [40, 24],
      [43, 3],
      [66, 22],
    ] as const;

    const error: string[] = [];
    for (const [bookNo, chapterNo] of stichprobe) {
      const book = BIBLE_BOOKS[bookNo - 1];
      const content = readVaultFile(chapterPath(book, chapterNo));
      if (content === null) {
        error.push(`${book.name} ${chapterNo}: Datei fehlt`);
        continue;
      }
      const chapter = parseChapter(content);
      const nummern = chapter.verses.map((v) => v.number);
      const expected = [...Array(nummern.length)].map((_, i) => i + 1);
      if (JSON.stringify(nummern) !== JSON.stringify(expected)) {
        error.push(`${book.name} ${chapterNo}: ${nummern.slice(0, 5).join(",")}…`);
      }
    }
    expect(error).toEqual([]);
  });

  it("liefert für jedes Kapitel mindestens einen Vers", () => {
    const leer: string[] = [];
    for (const b of BIBLE_BOOKS) {
      for (let k = 1; k <= b.chapters; k++) {
        const content = readVaultFile(chapterPath(b, k));
        if (content === null) continue;
        if (parseChapter(content).verses.length === 0) leer.push(`${b.name} ${k}`);
      }
    }
    expect(leer.slice(0, 20), `${leer.length} Kapitel ohne erkannten Vers`).toEqual([]);
  });
});

describe.skipIf(!existing)("Markierungen gegen echte Verse", () => {
  it("stellt jeden Vers von 1. Mose 49 zeichengenau wieder her", () => {
    // The plugin's most dangerous path, checked against real text: highlight,
    // remove again, and the original must come back.
    const content = readVaultFile(chapterPath(BIBLE_BOOKS[0], 49))!;
    const chapter = parseChapter(content);
    const error: string[] = [];

    for (const verse of chapter.verses) {
      /*
       * The search runs in the *plain text*, not in the Markdown.
       *
       * `applyHighlight` computes in plain-text positions. While the Bible
       * folder was unhighlighted the two coincided; as soon as a `==` stands
       * in the verse, every piece of markup shifts the Markdown position
       * against the plain-text one, and the highlight landed beside it.
       */
      const klartext = plain(verse.text);
      const words = klartext.split(" ");
      if (words.length < 3) continue;
      const excerpt = words.slice(1, 3).join(" ");
      const from = klartext.indexOf(excerpt);

      const applied = applyHighlight(verse.text, from, from + excerpt.length, "rot");
      if (!applied.ok) {
        // If the selection overlaps an existing highlight, refusing is
        // correct — that is not a failure.
        if (!schonMarkiert(verse.text)) error.push(`V${verse.number}: ${applied.reason}`);
        continue;
      }
      const back = removeHighlight(applied.markdown, newHighlightIndex(verse.text, from));
      if (!back.ok || back.markdown !== verse.text) {
        error.push(`V${verse.number}: nicht wiederhergestellt`);
      }
    }

    expect(chapter.verses.length).toBe(33);
    expect(error).toEqual([]);
  });

  it("lässt beim Schreiben in die Kapiteldatei alles Übrige unberührt", () => {
    const content = readVaultFile(chapterPath(BIBLE_BOOKS[0], 49))!;
    const chapter = parseChapter(content);
    const verse = chapter.byNumber.get(14)!;

    const applied = applyHighlight(verse.text, 13, 41, "rot");
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    const updated = replaceVerseText(content, verse.textStart, verse.textEnd, applied.markdown);

    // Everything before and after the verse stayed identical.
    expect(updated.slice(0, verse.textStart)).toBe(content.slice(0, verse.textStart));
    expect(updated.slice(verse.textStart + applied.markdown.length)).toBe(content.slice(verse.textEnd));

    // And the file stays readable: same verses, same plain text.
    const wieder = parseChapter(updated);
    expect(wieder.verses.map((v) => v.number)).toEqual(chapter.verses.map((v) => v.number));
    expect(plain(wieder.byNumber.get(14)!.text)).toBe(verse.text);
  });

  it("überlebt alle sechs Farben auf echtem Text", () => {
    const content = readVaultFile(chapterPath(BIBLE_BOOKS[39], 24))!;
    const verse = parseChapter(content).byNumber.get(14)!;
    for (const color of HIGHLIGHT_COLORS) {
      const applied = applyHighlight(verse.text, 0, 10, color);
      expect(applied.ok, color).toBe(true);
      if (!applied.ok) continue;
      const back = removeHighlight(applied.markdown, 0);
      expect(back.ok && back.markdown, color).toBe(verse.text);
    }
  });
});
