import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { chapterPath, pathVariants } from "../../src/core/pathResolver";
import { parseChapter, lastVerseNumber } from "../../src/core/chapterParser";
import { plain } from "../../src/core/highlightCodec";
import { applyHighlight, removeHighlight, replaceVerseText } from "../../src/core/highlightOps";
import { HIGHLIGHT_COLORS } from "../../src/core/types";
import { neueMarkierungsNummer, schonMarkiert } from "../__tests__/support/highlights";

/**
 * Prüft die Annahmen des Kerns gegen den echten Vault.
 *
 * Alle anderen Tests arbeiten mit erfundenen Beispielen und können deshalb
 * nur bestätigen, dass der Code tut, was ich mir gedacht habe. Dieser hier
 * prüft, ob das Gedachte mit der Wirklichkeit übereinstimmt — genau daran ist
 * im Prototyp der Sonderfall der Einkapitel-Bücher aufgefallen.
 *
 * Ohne Vault überspringt er sich, damit die Suite anderswo lauffähig bleibt.
 * Anderer Ort: VAULT_PATH=/path/zum/vault npm test
 */

const VAULT = process.env.VAULT_PATH ?? "/Users/yves/Documents/Notes";
const BIBELORDNER = join(VAULT, "Resources/Bibel");
const existing = existsSync(BIBELORDNER);

/** Liest eine Vault-Datei und probiert dabei beide Unicode-Schreibweisen. */
function leseVaultDatei(relativerPfad: string): string | null {
  for (const variante of pathVariants(relativerPfad)) {
    const absolut = join(VAULT, variante);
    if (existsSync(absolut)) return readFileSync(absolut, "utf8");
  }
  return null;
}

describe.skipIf(!existing)("Kern gegen echten Vault", () => {
  it("findet den Bibelordner", () => {
    expect(existing, `${BIBELORDNER} nicht gefunden`).toBe(true);
  });

  it("löst für alle 66 Bücher das erste Kapitel auf", () => {
    const fehlend = BIBLE_BOOKS.filter((b) => leseVaultDatei(chapterPath(b, 1)) === null).map(
      (b) => `${b.number} ${b.name} → ${chapterPath(b, 1)}`,
    );
    expect(fehlend, "Diese Bücher sind über den aufgelösten Pfad nicht erreichbar").toEqual([]);
  });

  it("löst jedes einzelne der 1189 Kapitel auf", () => {
    const fehlend: string[] = [];
    for (const b of BIBLE_BOOKS) {
      for (let k = 1; k <= b.chapters; k++) {
        if (leseVaultDatei(chapterPath(b, k)) === null) fehlend.push(`${b.name} ${k}`);
      }
    }
    expect(fehlend.slice(0, 20), `${fehlend.length} Kapitel fehlen`).toEqual([]);
  });

  it("erreicht Einkapitel-Bücher über die Datei ohne Kapitelnummer", () => {
    for (const b of BIBLE_BOOKS.filter((x) => x.chapters === 1)) {
      const path = chapterPath(b, 1);
      expect(path, b.name).toBe(`Resources/Bibel/${b.folder}/${b.name}.md`);
      expect(leseVaultDatei(path), `${b.name} nicht lesbar`).not.toBeNull();
    }
  });

  it("erreicht Bücher mit Umlaut im Namen", () => {
    // Der Vault legt sie in NFD ab; ein reiner NFC-Pfad allein träfe nichts.
    const mitUmlaut = BIBLE_BOOKS.filter((b) => /[äöüÄÖÜ]/.test(b.name));
    expect(mitUmlaut.length).toBeGreaterThanOrEqual(5);
    for (const b of mitUmlaut) {
      expect(leseVaultDatei(chapterPath(b, 1)), b.name).not.toBeNull();
    }
  });
});

describe.skipIf(!existing)("Kapitelparser gegen echte Dateien", () => {
  it("liest 1. Mose 49 mit 33 Versen", () => {
    const content = leseVaultDatei(chapterPath(BIBLE_BOOKS[0], 49))!;
    const chapter = parseChapter(content);
    expect(chapter.verses).toHaveLength(33);
    expect(lastVerseNumber(chapter)).toBe(33);
  });

  it("liest den bekannten Wortlaut von 1. Mose 49:14", () => {
    const content = leseVaultDatei(chapterPath(BIBLE_BOOKS[0], 49))!;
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
    for (const [buchNr, kapitelNr] of stichprobe) {
      const book = BIBLE_BOOKS[buchNr - 1];
      const content = leseVaultDatei(chapterPath(book, kapitelNr));
      if (content === null) {
        error.push(`${book.name} ${kapitelNr}: Datei fehlt`);
        continue;
      }
      const chapter = parseChapter(content);
      const nummern = chapter.verses.map((v) => v.number);
      const expected = [...Array(nummern.length)].map((_, i) => i + 1);
      if (JSON.stringify(nummern) !== JSON.stringify(expected)) {
        error.push(`${book.name} ${kapitelNr}: ${nummern.slice(0, 5).join(",")}…`);
      }
    }
    expect(error).toEqual([]);
  });

  it("liefert für jedes Kapitel mindestens einen Vers", () => {
    const leer: string[] = [];
    for (const b of BIBLE_BOOKS) {
      for (let k = 1; k <= b.chapters; k++) {
        const content = leseVaultDatei(chapterPath(b, k));
        if (content === null) continue;
        if (parseChapter(content).verses.length === 0) leer.push(`${b.name} ${k}`);
      }
    }
    expect(leer.slice(0, 20), `${leer.length} Kapitel ohne erkannten Vers`).toEqual([]);
  });
});

describe.skipIf(!existing)("Markierungen gegen echte Verse", () => {
  it("stellt jeden Vers von 1. Mose 49 zeichengenau wieder her", () => {
    // Der gefährlichste Weg des Plugins, gegen echten Text geprüft:
    // markieren, wieder entfernen, Original muss zurückkommen.
    const content = leseVaultDatei(chapterPath(BIBLE_BOOKS[0], 49))!;
    const chapter = parseChapter(content);
    const error: string[] = [];

    for (const verse of chapter.verses) {
      /*
       * Gesucht wird im *Klartext*, nicht im Markdown.
       *
       * `applyHighlight` rechnet in Klartextpositionen. Solange der
       * Bibelordner unmarkiert war, fielen beide zusammen; sobald ein `==`
       * im Vers steht, verschiebt jede Auszeichnung die Markdown-Position
       * gegen die Klartextposition, und die Markierung landete daneben.
       */
      const klartext = plain(verse.text);
      const woerter = klartext.split(" ");
      if (woerter.length < 3) continue;
      const excerpt = woerter.slice(1, 3).join(" ");
      const from = klartext.indexOf(excerpt);

      const applied = applyHighlight(verse.text, from, from + excerpt.length, "rot");
      if (!applied.ok) {
        // Überschneidet die Auswahl eine bestehende Markierung, ist die
        // Ablehnung richtig — das ist kein Fehler.
        if (!schonMarkiert(verse.text)) error.push(`V${verse.number}: ${applied.reason}`);
        continue;
      }
      const back = removeHighlight(applied.markdown, neueMarkierungsNummer(verse.text, from));
      if (!back.ok || back.markdown !== verse.text) {
        error.push(`V${verse.number}: nicht wiederhergestellt`);
      }
    }

    expect(chapter.verses.length).toBe(33);
    expect(error).toEqual([]);
  });

  it("lässt beim Schreiben in die Kapiteldatei alles Übrige unberührt", () => {
    const content = leseVaultDatei(chapterPath(BIBLE_BOOKS[0], 49))!;
    const chapter = parseChapter(content);
    const verse = chapter.byNumber.get(14)!;

    const applied = applyHighlight(verse.text, 13, 41, "rot");
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    const updated = replaceVerseText(content, verse.textStart, verse.textEnd, applied.markdown);

    // Alles vor und nach dem Vers ist identisch geblieben.
    expect(updated.slice(0, verse.textStart)).toBe(content.slice(0, verse.textStart));
    expect(updated.slice(verse.textStart + applied.markdown.length)).toBe(content.slice(verse.textEnd));

    // Und die Datei bleibt lesbar: gleiche Verse, gleicher Klartext.
    const wieder = parseChapter(updated);
    expect(wieder.verses.map((v) => v.number)).toEqual(chapter.verses.map((v) => v.number));
    expect(plain(wieder.byNumber.get(14)!.text)).toBe(verse.text);
  });

  it("überlebt alle sechs Farben auf echtem Text", () => {
    const content = leseVaultDatei(chapterPath(BIBLE_BOOKS[39], 24))!;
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
