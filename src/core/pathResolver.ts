import type { BibleBook } from "./types";

/**
 * Translates scripture references into vault paths.
 *
 * Two quirks make this trickier than it looks:
 *
 * 1. Single-chapter books live in the vault as "<Book>.md", not as
 *    "<Book> 1.md". Obadja, Philemon, 2. and 3. Johannes and Judas are
 *    affected. Without the special case those five books are simply
 *    unreachable.
 *
 * 2. macOS stores filenames in NFD — "Könige" sits there as "Ko" plus a
 *    combining diaeresis. Obsidian compares paths as strings, so an NFC path
 *    never matches an NFD entry. Hence no string equality here, but
 *    `normalizePath` and `pathVariants`.
 */

export const DEFAULT_BIBLE_FOLDER = "Resources/Bibel";

/** Normalises a path for comparison (NFC). */
export function normalizePath(path: string): string {
  return path.normalize("NFC");
}

/**
 * Both Unicode spellings of a path, without duplicates.
 *
 * Meant for adapters: try NFC first, then NFD — depending on how Obsidian
 * indexed the entry.
 */
export function pathVariants(path: string): string[] {
  const nfc = path.normalize("NFC");
  const nfd = path.normalize("NFD");
  return nfc === nfd ? [nfc] : [nfc, nfd];
}

/** A book's folder, e.g. "01 1. Mose". */
export function bookFolder(book: BibleBook): string {
  return book.folder;
}

/**
 * A chapter's filename.
 *
 * Books with only one chapter are named in the vault after the book itself.
 */
export function chapterFileName(book: BibleBook, chapter: number): string {
  assertChapterInRange(book, chapter);
  return book.chapters === 1 ? `${book.name}.md` : `${book.name} ${chapter}.md`;
}

/**
 * The name under which a wiki link reaches the chapter file.
 *
 * The same as `chapterFileName` without the extension — and needed for the
 * same reason: a single-chapter book sits in the vault as `Obadja.md`, so a
 * link has to read `[[Obadja#5]]` and not `[[Obadja 1#5]]`.
 *
 * The reason this function exists at all: the special case was fixed in
 * `chapterFileName`, but `insertBuilders` and `noteNaming` went on assembling
 * `${book.name} ${chapter}` by hand. Five books therefore got links, embed
 * anchors and frontmatter references pointing at files that do not exist.
 * Anyone who needs an anchor gets it here.
 *
 * Deliberately without range checking: an anchor is a string, and an exception
 * in the middle of drawing a card would be worse than a link that goes
 * nowhere.
 */
export function chapterAnchor(book: BibleBook, chapter: number): string {
  return book.chapters === 1 ? book.name : `${book.name} ${chapter}`;
}

/** Full vault path of a chapter file. */
export function chapterPath(
  book: BibleBook,
  chapter: number,
  bibleFolder: string = DEFAULT_BIBLE_FOLDER,
): string {
  const basis = bibleFolder.replace(/\/+$/, "");
  return normalizePath(`${basis}/${bookFolder(book)}/${chapterFileName(book, chapter)}`);
}

/** Path of the book overview, e.g. "Resources/Bibel/01 1. Mose/1. Mose.md". */
export function bookOverviewPath(
  book: BibleBook,
  bibleFolder: string = DEFAULT_BIBLE_FOLDER,
): string {
  const basis = bibleFolder.replace(/\/+$/, "");
  return normalizePath(`${basis}/${bookFolder(book)}/${book.name}.md`);
}

/**
 * Checks whether a path lies inside the Bible folder.
 *
 * Needed to keep Bible files out of the mention search — otherwise every verse
 * quotes itself.
 */
export function isInsideBibleFolder(
  path: string,
  bibleFolder: string = DEFAULT_BIBLE_FOLDER,
): boolean {
  const basis = normalizePath(bibleFolder.replace(/\/+$/, ""));
  return normalizePath(path).startsWith(`${basis}/`);
}

function assertChapterInRange(book: BibleBook, chapter: number): void {
  if (!Number.isInteger(chapter) || chapter < 1 || chapter > book.chapters) {
    throw new RangeError(
      `${book.name} hat ${book.chapters} Kapitel — Kapitel ${chapter} gibt es nicht.`,
    );
  }
}

/**
 * Does the path lie in one of the excluded folders?
 *
 * Meant for the mention search. An imported archive can otherwise swamp the
 * study pane completely: of 9477 scripture references found in one vault, 9192
 * came from a single OneNote import.
 *
 * Comparison is folder by folder, not a bare string prefix — "_Archiv" does
 * not also cover "_Archivierung". An empty or whitespace-only entry is
 * skipped, otherwise the entire vault would drop out.
 */
export function isInsideExcludedFolder(path: string, excluded2: string[]): boolean {
  const target = normalizePath(path);
  for (const raw of excluded2) {
    const folder = normalizePath(raw.trim().replace(/^\/+/, "").replace(/\/+$/, ""));
    if (!folder) continue;
    if (target === folder || target.startsWith(`${folder}/`)) return true;
  }
  return false;
}

/**
 * The topmost folder of a path, or `null` for a file at the root.
 */
export function topFolder(path: string): string | null {
  const parts = normalizePath(path).split("/");
  return parts.length > 1 && parts[0] !== "" ? parts[0] : null;
}

export interface Overflow {
  /** The top folder the majority comes from. */
  folder: string;
  /** How many hits come from it. */
  ofThose: number;
  /** How many there are in total. */
  total: number;
}

/**
 * Does a single folder swamp the mentions for one verse?
 *
 * The "exclude folder from the mention search" setting is the one you need
 * first in a vault that has grown — and it ships empty. Measured against a
 * real vault: of 9458 scripture references found, 9356 came from a single
 * OneNote import and 102 from actual study. The study pane was showing 99 %
 * noise, and nothing in the program said there was a switch for it.
 *
 * Reported only from `minimum` hits upwards, and only when one folder supplies
 * more than `share` of them: with three mentions from two folders nothing is
 * swamped, and a hint that always fires gets clicked away.
 */
export function coveringFolder(
  pfade: string[],
  mindestens = 8,
  anteil = 0.6,
): Overflow | null {
  if (pfade.length < mindestens) return null;

  const counted = new Map<string, number>();
  for (const path of pfade) {
    const folder = topFolder(path);
    if (folder) counted.set(folder, (counted.get(folder) ?? 0) + 1);
  }

  let bester: Overflow | null = null;
  for (const [folder, ofThose] of counted) {
    if (ofThose <= (bester?.ofThose ?? 0)) continue;
    bester = { folder, ofThose, total: pfade.length };
  }

  return bester && bester.ofThose > pfade.length * anteil ? bester : null;
}
