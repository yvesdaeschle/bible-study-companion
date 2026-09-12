import { App, TFile, TFolder, normalizePath as obsidianNormalizePath } from "obsidian";
import type { BibleBook } from "../core/types";
import { chapterPath, pathVariants } from "../core/pathResolver";

/**
 * Access to vault files.
 *
 * The only reason this is a file of its own: Obsidian compares paths as
 * strings. On macOS umlauts in filenames sit decomposed on disk ("Ko" plus a
 * combining diaeresis) while our paths are composed. A direct comparison would
 * miss every book with an umlaut — so the lookup here always goes through both
 * spellings.
 */

/** Finds a file regardless of the path's Unicode spelling. */
export function findFile(app: App, path: string): TFile | null {
  for (const variante of pathVariants(path)) {
    const file = app.vault.getAbstractFileByPath(variante);
    if (file instanceof TFile) return file;
  }
  return null;
}

/** A book's chapter file. */
export function findChapterFile(
  app: App,
  book: BibleBook,
  chapter: number,
  bibleFolder: string,
): TFile | null {
  return findFile(app, chapterPath(book, chapter, bibleFolder));
}

/**
 * Reads a chapter. Returns `null` when the file is missing — the caller should
 * show that to the user rather than aborting with an exception.
 */
export async function readChapter(
  app: App,
  book: BibleBook,
  chapter: number,
  bibleFolder: string,
): Promise<string | null> {
  const file = findChapterFile(app, book, chapter, bibleFolder);
  if (!file) return null;
  // cachedRead is meant for pure display and spares the disk.
  return app.vault.cachedRead(file);
}

/**
 * Creates a folder if it is missing.
 *
 * This stood almost identically in two places — once for the notes folder,
 * once for the media index's folder. The only difference was where the path
 * came from, and the caller decides that better.
 *
 * If a file already sits there, it throws rather than overwriting it.
 */
export async function ensureFolder(app: App, folder: string): Promise<void> {
  const path = obsidianNormalizePath(folder);
  if (!path) return;

  const existing = app.vault.getAbstractFileByPath(path);
  if (existing instanceof TFolder) return;
  if (existing) throw new Error(`${path} ist eine Datei, kein Ordner.`);

  await app.vault.createFolder(path);
}
