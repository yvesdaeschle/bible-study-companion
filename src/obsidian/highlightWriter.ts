import { App, Notice } from "obsidian";
import type { BibleBook } from "../core/types";
import { parseChapter } from "../core/chapterParser";
import { applyToVerse, replaceVerseText, type OpResult } from "../core/highlightOps";
import { chapterPath } from "../core/pathResolver";
import { findChapterFile } from "./vaultAccess";

/**
 * Schreibt eine geänderte Markierung in die Kapiteldatei zurück.
 *
 * Zwei Dinge müssen dafür stimmen, und sie sind nicht dasselbe.
 *
 * 1. **Nichts darf verloren gehen.** Gelesen, gerechnet und written wird
 *    in einem einzigen `vault.process` — Obsidian hält die Datei dabei unter
 *    Verschluss. Zwischen einem `read` und einem `modify` läge ein `await`,
 *    und in dieser Lücke gehen Änderungen verloren: zwei Klicks short
 *    hintereinander verloren so die erste Markierung, eine Änderung from
 *    aussen wurde überschrieben. Der Rückruf muss deshalb synchron bleiben —
 *    nichts hier darf `await`.
 *
 * 2. **Es muss das Richtige written werden.** Das leistet Punkt 1 nicht.
 *    Die Änderung trägt Positionen und Markierungsnummern aus der
 *    *gezeichneten* Ansicht mit sich; steht in der Datei inzwischen ein
 *    anderer Wortlaut, zeigen sie auf fremden Text. Darum reist der erwartete
 *    Verstext mit und wird im selben `process` verglichen — siehe
 *    `core/highlightOps.applyToVerse`.
 *
 * Verändert wird ausschliesslich der Bereich des einen Verses.
 */
export async function changeVerseHighlight(
  app: App,
  book: BibleBook,
  chapter: number,
  verseNumber: number,
  bibleFolder: string,
  /**
   * Der Verstext, auf den sich die Änderung bezieht — genau so, wie die
   * Ansicht ihn gezeichnet hat. Stimmt er nicht mehr, wird nicht written.
   */
  erwarteterVerstext: string,
  /** Bekommt den aktuellen Verstext, liefert den neuen. */
  aenderung: (verseMarkdown: string) => OpResult,
): Promise<boolean> {
  const file = findChapterFile(app, book, chapter, bibleFolder);
  if (!file) {
    new Notice(`Datei nicht gefunden: ${chapterPath(book, chapter, bibleFolder)}`);
    return false;
  }

  // Warum es hier geschehen ist, sagt der Nutzer erst nach dem Schreiben —
  // eine Notice im Rückruf würde die Datei unnötig lange gesperrt halten.
  let reason: string | null = null;

  await app.vault.process(file, (content) => {
    const verse = parseChapter(content).byNumber.get(verseNumber);
    if (!verse) {
      reason = `Vers ${verseNumber} steht nicht mehr in ${book.name} ${chapter}.`;
      return content;
    }

    const ergebnis = applyToVerse(erwarteterVerstext, verse.text, aenderung);
    if (!ergebnis.ok) {
      reason = ergebnis.reason;
      return content;
    }
    if (ergebnis.markdown === verse.text) return content; // nichts zu tun

    return replaceVerseText(content, verse.textStart, verse.textEnd, ergebnis.markdown);
  });

  if (reason !== null) {
    new Notice(reason);
    return false;
  }
  // Auch wenn nichts zu tun war, gilt der Vorgang als geglückt — die Ansicht
  // darf sich updated zeichnen.
  return true;
}
