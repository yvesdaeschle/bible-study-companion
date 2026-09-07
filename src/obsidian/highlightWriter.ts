import { App, Notice } from "obsidian";
import type { BibleBook } from "../core/types";
import { parseChapter } from "../core/chapterParser";
import { replaceVerseText, type OpResult } from "../core/highlightOps";
import { chapterPath } from "../core/pathResolver";
import { findChapterFile } from "./vaultAccess";

/**
 * Schreibt eine geänderte Markierung in die Kapiteldatei zurück.
 *
 * Der Ablauf ist bewusst umständlich: Die Datei wird unmittelbar vor dem
 * Schreiben frisch gelesen — nicht aus dem Zwischenspeicher — und der Vers
 * darin erneut gesucht. Zwischen Anzeige und Klick kann die Datei sich
 * geändert haben, etwa durch Synchronisation oder ein offenes Editorfenster.
 * Ohne das erneute Lesen würde ein veralteter Stand zurückgeschrieben und
 * fremde Änderungen stillschweigend überschrieben.
 *
 * Verändert wird ausschliesslich der Bereich des einen Verses.
 */
export async function changeVerseHighlight(
  app: App,
  book: BibleBook,
  chapter: number,
  verseNumber: number,
  bibleFolder: string,
  /** Bekommt den aktuellen Verstext, liefert den neuen. */
  aenderung: (verseMarkdown: string) => OpResult,
): Promise<boolean> {
  const datei = findChapterFile(app, book, chapter, bibleFolder);
  if (!datei) {
    new Notice(`Datei nicht gefunden: ${chapterPath(book, chapter, bibleFolder)}`);
    return false;
  }

  const inhalt = await app.vault.read(datei);
  const vers = parseChapter(inhalt).byNumber.get(verseNumber);
  if (!vers) {
    new Notice(`Vers ${verseNumber} steht nicht mehr in ${book.name} ${chapter}.`);
    return false;
  }

  const ergebnis = aenderung(vers.text);
  if (!ergebnis.ok) {
    new Notice(ergebnis.reason);
    return false;
  }
  if (ergebnis.markdown === vers.text) return true; // nichts zu tun

  await app.vault.modify(
    datei,
    replaceVerseText(inhalt, vers.textStart, vers.textEnd, ergebnis.markdown),
  );
  return true;
}
