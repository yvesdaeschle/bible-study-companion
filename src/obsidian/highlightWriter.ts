import { App, Notice } from "obsidian";
import type { BibleBook } from "../core/types";
import { parseChapter } from "../core/chapterParser";
import { applyToVerse, replaceVerseText, type OpResult } from "../core/highlightOps";
import { chapterPath } from "../core/pathResolver";
import { findChapterFile } from "./vaultAccess";

/**
 * Writes a changed highlight back into the chapter file.
 *
 * Two things have to hold for that, and they are not the same.
 *
 * 1. **Nothing may be lost.** Reading, computing and writing happen in a
 *    single `vault.process` — Obsidian keeps the file locked throughout.
 *    Between a `read` and a `modify` there would be an `await`, and changes
 *    are lost in that gap: two clicks in quick succession lost the first
 *    highlight that way, and a change from outside was overwritten. The
 *    callback must therefore stay synchronous — nothing in here may `await`.
 *
 * 2. **The right thing has to be written.** Point 1 does not achieve that.
 *    The change carries positions and highlight indices from the *drawn* view;
 *    if the file meanwhile holds different wording, they point at someone
 *    else's text. So the expected verse text travels along and is compared
 *    inside the same `process` — see `core/highlightOps.applyToVerse`.
 *
 * Only the range of that one verse is modified.
 */
export async function changeVerseHighlight(
  app: App,
  book: BibleBook,
  chapter: number,
  verseNumber: number,
  bibleFolder: string,
  /**
   * The verse text the change refers to — exactly as the view drew it. If it
   * no longer matches, nothing is written.
   */
  expectedVerseText: string,
  /** Receives the current verse text, returns the new one. */
  change: (verseMarkdown: string) => OpResult,
): Promise<boolean> {
  const file = findChapterFile(app, book, chapter, bibleFolder);
  if (!file) {
    new Notice(`Datei nicht gefunden: ${chapterPath(book, chapter, bibleFolder)}`);
    return false;
  }

  // The reason is told to the user only after the write — a Notice inside the
  // callback would keep the file locked longer than necessary.
  let reason: string | null = null;

  await app.vault.process(file, (content) => {
    const verse = parseChapter(content).byNumber.get(verseNumber);
    if (!verse) {
      reason = `Vers ${verseNumber} steht nicht mehr in ${book.name} ${chapter}.`;
      return content;
    }

    const ergebnis = applyToVerse(expectedVerseText, verse.text, change);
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
  // Even when there was nothing to do the operation counts as successful —
  // the view may redraw.
  return true;
}
