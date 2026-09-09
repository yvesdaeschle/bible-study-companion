import { describe, it, expect } from "vitest";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { parseReference, formatRef } from "../../src/core/referenceParser";
import { chapterAnchor, chapterFileName } from "../../src/core/pathResolver";
import { buildLink, buildEmbed, anchorFor } from "../../src/core/insertBuilders";
import { noteTemplate, noteFileName, parseNoteFileName } from "../../src/core/noteNaming";
import { findMentions } from "../../src/core/mentionScanner";
import { parseEmbedTarget } from "../../src/core/embedParser";

/**
 * Obadja, Philemon, 2./3. Johannes, Judas — an einer Stelle gesammelt.
 *
 * `PLAN.md` führt die Einkapitel-Bücher als eine der vier Fallen aus dem
 * Prototyp, und behoben war sie in `chapterFileName`: die Datei heisst
 * `Obadja.md`, nicht `Obadja 1.md`. Vier weitere Stellen wussten davon nichts
 * und bauten `${book.name} ${chapter}` weiterhin von Hand zusammen:
 *
 *   buildLink        →  [[Obadja 1#5|…]]   toter Link, die Datei heisst anders
 *   noteTemplate     →  verse: "[[Obadja 1#5|…]]"          derselbe tote Link
 *   findMentions     →  [[Obadja#5]] ergab 0 Treffer      die richtige Form!
 *   parseEmbedTarget →  Obadja#5 ergab null                     keine Karte
 *
 * Perfide daran war, dass `buildEmbed` mit `![[Obadja 1#5]]` eine Karte
 * *rendert*: der eigene Parser verstand die eigene falsche Form. Nur Obsidian
 * fand die Datei nicht.
 *
 * Deshalb steht das hier zusammen und nicht verteilt: es ist eine Eigenschaft
 * der fünf Bücher, keine von fünf Funktionen. Wer eine sechste Stelle baut,
 * die einen Anker braucht, soll hier landen.
 */

const EINKAPITEL = BIBLE_BOOKS.filter((b) => b.chapters === 1);
const ref = (buch: (typeof BIBLE_BOOKS)[number], vers: number) => ({
  book: buch,
  chapter: 1,
  startVerse: vers,
  endVerse: vers,
});

describe("Einkapitel-Bücher", () => {
  it("sind genau die fünf", () => {
    expect(EINKAPITEL.map((b) => b.name)).toEqual([
      "Obadja",
      "Philemon",
      "2. Johannes",
      "3. Johannes",
      "Judas",
    ]);
  });

  it("haben einen Anker, der die Kapiteldatei trifft", () => {
    for (const b of EINKAPITEL) {
      expect(chapterAnchor(b, 1), b.name).toBe(chapterFileName(b, 1).replace(/\.md$/, ""));
    }
    // Bei allen anderen bleibt die Kapitelzahl selbstverständlich stehen.
    expect(chapterAnchor(BIBLE_BOOKS[0], 49)).toBe("1. Mose 49");
  });

  it("bekommen Links ohne Kapitelzahl", () => {
    for (const b of EINKAPITEL) {
      expect(anchorFor(ref(b, 5)), b.name).toBe(`${b.name}#5`);
      expect(buildLink(ref(b, 5)), b.name).toBe(`[[${b.name}#5|${b.shortName} 5]]`);
      expect(buildEmbed(ref(b, 5)), b.name).toBe(`![[${b.name}#5]]`);
    }
  });

  it("bekommen eine Versnotiz, deren Frontmatter auf die richtige Datei zeigt", () => {
    for (const b of EINKAPITEL) {
      const vorlage = noteTemplate(ref(b, 5), "Verstext", "NWÜ");
      expect(vorlage, b.name).toContain(`verse: "[[${b.name}#5|${b.shortName} 5]]"`);
    }
  });

  it("werden in der Schreibweise gefunden, die Obsidian selbst erzeugt", () => {
    for (const b of EINKAPITEL) {
      const [treffer] = findMentions(`Siehe [[${b.name}#5]] dazu.`);
      expect(treffer, `[[${b.name}#5]]`).toBeDefined();
      expect(treffer.book.number).toBe(b.number);
      expect(treffer.startVerse).toBe(5);
    }
  });

  it("werden als Einbettung erkannt", () => {
    for (const b of EINKAPITEL) {
      expect(parseEmbedTarget(`${b.name}#5`), `![[${b.name}#5]]`).toMatchObject({
        chapter: 1,
        startVerse: 5,
      });
    }
  });

  it("werden ohne Kapitelzahl zitiert — so wie in den Publikationen", () => {
    expect(parseReference("Judas 5")).toMatchObject({ chapter: 1, startVerse: 5, endVerse: 5 });
    expect(parseReference("Ob 3-5")).toMatchObject({ chapter: 1, startVerse: 3, endVerse: 5 });
    // Genau die Form, die Obsidian selbst in einen Link schreibt.
    expect(parseReference("Judas#3-5")).toMatchObject({ chapter: 1, startVerse: 3, endVerse: 5 });
    expect(parseEmbedTarget("Judas#3-5")).toMatchObject({ startVerse: 3, endVerse: 5 });
    expect(formatRef(ref(EINKAPITEL[0], 5))).toBe("Obadja 5");
    expect(formatRef(ref(EINKAPITEL[4], 5), true)).toBe("Jud 5");
  });

  it("bleiben in der ausgeschriebenen Form lesbar", () => {
    // Alte Notizen, alte Medien-Schlüssel, von Hand Getipptes.
    expect(parseReference("Judas 1:5")).toMatchObject({ chapter: 1, startVerse: 5 });
    expect(parseReference("Obadja 1:1")).toMatchObject({ chapter: 1, startVerse: 1 });
    // Ein zweites Kapitel gibt es trotzdem nicht.
    expect(parseReference("Obadja 2:1")).toBeNull();
    // Und der Bereichs-Sonderfall gilt nur für sie: bei einem Buch mit vielen
    // Kapiteln bleibt "1. Mose 49-14" ein Tippfehler und keine Stelle.
    expect(parseReference("1. Mose 49-14")).toBeNull();
    expect(parseReference("Matthäus 24-14")).toBeNull();
  });

  it("behalten einen Dateinamen, der sich zurücklesen lässt", () => {
    // Der Dateiname folgt nicht der Zitierweise: `parseNoteFileName` erwartet
    // "Buch Kapitel-Vers", und ein "Ob 5" wäre danach nicht mehr zuzuordnen.
    for (const b of EINKAPITEL) {
      const name = noteFileName(ref(b, 5), "ein Gedanke");
      expect(name, b.name).toBe(`${b.shortName} 1-5 ein Gedanke.md`);
      const zurueck = parseNoteFileName(name);
      expect(zurueck?.book.number, b.name).toBe(b.number);
      expect(zurueck?.startVerse, b.name).toBe(5);
    }
  });
});
