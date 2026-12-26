import { App, TAbstractFile, TFile, TFolder, normalizePath as obsidianNormalizePath } from "obsidian";
import type { BibleBook } from "../core/types";
import { chapterPath, pathVariants } from "../core/pathResolver";
import type { LastVerseOf } from "../core/refRange";

/**
 * Access to vault files.
 *
 * The only reason this is a file of its own: Obsidian compares paths as
 * strings. On macOS umlauts in filenames sit decomposed on disk ("Ko" plus a
 * combining diaeresis) while our paths are composed. A direct comparison would
 * miss every book with an umlaut — so the lookup here always goes through both
 * spellings.
 */

/** Finds a file or folder regardless of the path's Unicode spelling. */
export function findAbstractFile(app: App, path: string): TAbstractFile | null {
  if (!path || !path.trim()) return null;
  const normalized = obsidianNormalizePath(path);
  for (const variant of pathVariants(normalized)) {
    const entry = app.vault?.getAbstractFileByPath?.(variant);
    if (entry) return entry;
  }
  return null;
}

/** Finds a file regardless of the path's Unicode spelling. */
export function findFile(app: App, path: string): TFile | null {
  const file = findAbstractFile(app, path);
  return file instanceof TFile ? file : null;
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
  try {
    // cachedRead is meant for pure display and spares the disk.
    return await app.vault.cachedRead(file);
  } catch (error) {
    // Deleted between the lookup and the read, or not yet downloaded by a sync
    // client: for the reader that is the same as missing, not a crash that
    // leaves the previous chapter standing under the new title.
    console.warn(`[Bible Study Companion] Could not read ${file.path}:`, error);
    return null;
  }
}

/** Does the Bible folder exist at all? Tells an empty vault from one missing chapter. */
export function bibleFolderExists(app: App, bibleFolder: string): boolean {
  const path = obsidianNormalizePath(bibleFolder);
  return findAbstractFile(app, path) instanceof TFolder;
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
  if (!folder || !folder.trim()) return;
  const path = obsidianNormalizePath(folder);
  if (!path || path === "/") return;

  const segments = path.split("/").filter(Boolean);
  let current = "";
  for (const segment of segments) {
    current = current ? `${current}/${segment}` : segment;
    const existing = findAbstractFile(app, current);
    if (existing instanceof TFolder) continue;
    if (existing) throw new Error(`${current} ist eine Datei, kein Ordner.`);
    try {
      await app.vault.createFolder(current);
    } catch (error) {
      // Tolerate concurrent creation of the same folder; rethrow any real failure.
      if (findAbstractFile(app, current) instanceof TFolder) continue;
      throw error;
    }
  }
}

/**
 * The last verse of a chapter, read from Obsidian's metadata cache.
 *
 * A chapter file carries one `###### N` heading per verse, and the cache
 * already holds them — no read of the file. `null` when the file or its cache
 * entry is missing; callers then fall back to `MAX_VERSE`.
 */
export function chapterLastVerse(
  app: App,
  book: BibleBook,
  chapter: number,
  bibleFolder: string,
): number | null {
  const file = findChapterFile(app, book, chapter, bibleFolder);
  if (!file) return null;
  const headings = app.metadataCache?.getFileCache?.(file)?.headings ?? [];
  let last: number | null = null;
  for (const heading of headings) {
    if (heading.level !== 6 || !/^\d+$/.test(heading.heading.trim())) continue;
    const verse = Number(heading.heading.trim());
    if (last === null || verse > last) last = verse;
  }
  return last;
}

/** `chapterLastVerse` bound to a Bible folder, in the shape `core/refRange.ts` asks for. */
export function lastVerseResolver(app: App, bibleFolder: () => string): LastVerseOf {
  return (book, chapter) => chapterLastVerse(app, book, chapter, bibleFolder());
}
