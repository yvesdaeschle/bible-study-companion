import { describe, it, expect } from "vitest";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { parseReference, formatRef } from "../../src/core/referenceParser";
import { chapterAnchor, chapterFileName } from "../../src/core/pathResolver";
import { buildLink, buildEmbed, anchorFor } from "../../src/core/insertBuilders";
import { noteTemplate, noteFileName, parseNoteFileName } from "../../src/core/noteNaming";
import { findMentions } from "../../src/core/mentionScanner";
import { parseEmbedTarget } from "../../src/core/embedParser";

/**
 * Obadja, Philemon, 2./3. Johannes, Judas — collected in one place.
 *
 * `PLAN.md` lists the single-chapter books as one of the four traps from the
 * prototype, and it was fixed in `chapterFileName`: the file is called
 * `Obadja.md`, not `Obadja 1.md`. Four further places knew nothing of it and
 * went on assembling `${book.name} ${chapter}` by hand:
 *
 *   buildLink        →  [[Obadja 1#5|…]]  dead link, the file is named else
 *   noteTemplate     →  verse: "[[Obadja 1#5|…]]"        the same dead link
 *   findMentions     →  [[Obadja#5]] gave 0 hits       the correct form!
 *   parseEmbedTarget →  Obadja#5 gave null                     no card
 *
 * The insidious part was that `buildEmbed` *renders* a card for
 * `![[Obadja 1#5]]`: our own parser understood our own wrong form. Only
 * Obsidian could not find the file.
 *
 * So it stands together here rather than scattered: it is a property of the
 * five books, not of five functions. Anyone building a sixth place that needs
 * an anchor should land here.
 */

const SINGLE_CHAPTER = BIBLE_BOOKS.filter((b) => b.chapters === 1);
const ref = (book: (typeof BIBLE_BOOKS)[number], verse: number) => ({
  book: book,
  chapter: 1,
  startVerse: verse,
  endVerse: verse,
});

describe("Einkapitel-Bücher", () => {
  it("sind genau die fünf", () => {
    expect(SINGLE_CHAPTER.map((b) => b.name)).toEqual([
      "Obadja",
      "Philemon",
      "2. Johannes",
      "3. Johannes",
      "Judas",
    ]);
  });

  it("haben einen Anker, der die Kapiteldatei trifft", () => {
    for (const b of SINGLE_CHAPTER) {
      expect(chapterAnchor(b, 1), b.name).toBe(chapterFileName(b, 1).replace(/\.md$/, ""));
    }
    // For all the others the chapter number stays, of course.
    expect(chapterAnchor(BIBLE_BOOKS[0], 49)).toBe("1. Mose 49");
  });

  it("bekommen Links ohne Kapitelzahl", () => {
    for (const b of SINGLE_CHAPTER) {
      expect(anchorFor(ref(b, 5)), b.name).toBe(`${b.name}#5`);
      expect(buildLink(ref(b, 5)), b.name).toBe(`[[${b.name}#5|${b.shortName} 5]]`);
      expect(buildEmbed(ref(b, 5)), b.name).toBe(`![[${b.name}#5]]`);
    }
  });

  it("bekommen eine Versnotiz, deren Frontmatter auf die richtige Datei zeigt", () => {
    for (const b of SINGLE_CHAPTER) {
      const vorlage = noteTemplate(ref(b, 5), "Verstext", "NWÜ");
      expect(vorlage, b.name).toContain(`verse: "[[${b.name}#5|${b.shortName} 5]]"`);
    }
  });

  it("werden in der Schreibweise gefunden, die Obsidian selbst erzeugt", () => {
    for (const b of SINGLE_CHAPTER) {
      const [match] = findMentions(`Siehe [[${b.name}#5]] dazu.`);
      expect(match, `[[${b.name}#5]]`).toBeDefined();
      expect(match.book.number).toBe(b.number);
      expect(match.startVerse).toBe(5);
    }
  });

  it("werden als Einbettung erkannt", () => {
    for (const b of SINGLE_CHAPTER) {
      expect(parseEmbedTarget(`${b.name}#5`), `![[${b.name}#5]]`).toMatchObject({
        chapter: 1,
        startVerse: 5,
      });
    }
  });

  it("werden ohne Kapitelzahl zitiert — so wie in den Publikationen", () => {
    expect(parseReference("Judas 5")).toMatchObject({ chapter: 1, startVerse: 5, endVerse: 5 });
    expect(parseReference("Ob 3-5")).toMatchObject({ chapter: 1, startVerse: 3, endVerse: 5 });
    // Exactly the form Obsidian itself writes into a link.
    expect(parseReference("Judas#3-5")).toMatchObject({ chapter: 1, startVerse: 3, endVerse: 5 });
    expect(parseEmbedTarget("Judas#3-5")).toMatchObject({ startVerse: 3, endVerse: 5 });
    expect(formatRef(ref(SINGLE_CHAPTER[0], 5))).toBe("Obadja 5");
    expect(formatRef(ref(SINGLE_CHAPTER[4], 5), true)).toBe("Jud 5");
  });

  it("bleiben in der ausgeschriebenen Form lesbar", () => {
    // Old notes, old media keys, things typed by hand.
    expect(parseReference("Judas 1:5")).toMatchObject({ chapter: 1, startVerse: 5 });
    expect(parseReference("Obadja 1:1")).toMatchObject({ chapter: 1, startVerse: 1 });
    // There is still no second chapter.
    expect(parseReference("Obadja 2:1")).toBeNull();
    // And the range special case applies only to them: in a book with many
    // chapters "1. Mose 49-14" stays a typo and not a reference.
    expect(parseReference("1. Mose 49-14")).toBeNull();
    expect(parseReference("Matthäus 24-14")).toBeNull();
  });

  it("behalten einen Dateinamen, der sich zurücklesen lässt", () => {
    // The filename does not follow the citation style: `parseNoteFileName`
    // expects "book chapter-verse", and an "Ob 5" could no longer be mapped.
    for (const b of SINGLE_CHAPTER) {
      const name = noteFileName(ref(b, 5), "ein Gedanke");
      expect(name, b.name).toBe(`${b.shortName} 1-5 ein Gedanke.md`);
      const back = parseNoteFileName(name);
      expect(back?.book.number, b.name).toBe(b.number);
      expect(back?.startVerse, b.name).toBe(5);
    }
  });
});
