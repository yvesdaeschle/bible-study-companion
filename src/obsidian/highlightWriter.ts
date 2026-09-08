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
 * 1. **Nichts darf verloren gehen.** Gelesen, gerechnet und geschrieben wird
 *    in einem einzigen `vault.process` — Obsidian hält die Datei dabei unter
 *    Verschluss. Zwischen einem `read` und einem `modify` läge ein `await`,
 *    und in dieser Lücke gehen Änderungen verloren: zwei Klicks kurz
 *    hintereinander verloren so die erste Markierung, eine Änderung von
 *    aussen wurde überschrieben. Der Rückruf muss deshalb synchron bleiben —
 *    nichts hier darf `await`.
 *
 * 2. **Es muss das Richtige geschrieben werden.** Das leistet Punkt 1 nicht.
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
   * Ansicht ihn gezeichnet hat. Stimmt er nicht mehr, wird nicht geschrieben.
   */
  erwarteterVerstext: string,
  /** Bekommt den aktuellen Verstext, liefert den neuen. */
  aenderung: (verseMarkdown: string) => OpResult,
): Promise<boolean> {
  const datei = findChapterFile(app, book, chapter, bibleFolder);
  if (!datei) {
    new Notice(`Datei nicht gefunden: ${chapterPath(book, chapter, bibleFolder)}`);
    return false;
  }

  // Warum es hier geschehen ist, sagt der Nutzer erst nach dem Schreiben —
  // eine Notice im Rückruf würde die Datei unnötig lange gesperrt halten.
  let grund: string | null = null;

  await app.vault.process(datei, (inhalt) => {
    const vers = parseChapter(inhalt).byNumber.get(verseNumber);
    if (!vers) {
      grund = `Vers ${verseNumber} steht nicht mehr in ${book.name} ${chapter}.`;
      return inhalt;
    }

    const ergebnis = applyToVerse(erwarteterVerstext, vers.text, aenderung);
    if (!ergebnis.ok) {
      grund = ergebnis.reason;
      return inhalt;
    }
    if (ergebnis.markdown === vers.text) return inhalt; // nichts zu tun

    return replaceVerseText(inhalt, vers.textStart, vers.textEnd, ergebnis.markdown);
  });

  if (grund !== null) {
    new Notice(grund);
    return false;
  }
  // Auch wenn nichts zu tun war, gilt der Vorgang als geglückt — die Ansicht
  // darf sich neu zeichnen.
  return true;
}
