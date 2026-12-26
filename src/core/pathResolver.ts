import type { BibleBook } from "./types";
import { BIBLE_BOOKS } from "../data/bibleBooks";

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

export const DEFAULT_BIBLE_FOLDER = "_System/Bibel";

/** Normalises a path for comparison (NFC). */
export function normalizePath(path: string): string {
  return path.normalize("NFC");
}

function hasTraversal(path: string): boolean {
  return normalizePath(path).split("/").includes("..");
}

function cleanPath(path: string): string {
  return normalizePath(path).replace(/^\/+/, "").replace(/\/+$/, "");
}

/**
 * Whether two vault paths name the same file, in either Unicode spelling.
 * A missing path is never the same as anything.
 */
export function samePath(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const na = cleanPath(a);
  const nb = cleanPath(b);
  return na !== "" && na === nb;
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
  const basis = cleanPath(bibleFolder);
  return normalizePath(
    basis
      ? `${basis}/${book.folder}/${chapterFileName(book, chapter)}`
      : `${book.folder}/${chapterFileName(book, chapter)}`,
  );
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
  if (hasTraversal(path) || hasTraversal(bibleFolder)) return false;
  const basis = cleanPath(bibleFolder);
  if (!basis) return false;
  return normalizePath(path).replace(/^\/+/, "").startsWith(`${basis}/`);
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
 * study pane completely: a single OneNote import can bring thousands of
 * references (see the README).
 *
 * Comparison is folder by folder, not a bare string prefix — "_Archiv" does
 * not also cover "_Archivierung". An empty or whitespace-only entry is
 * skipped, otherwise the entire vault would drop out.
 */
export function isInsideExcludedFolder(path: string, isExcluded: string[]): boolean {
  if (hasTraversal(path)) return false;
  const target = normalizePath(path).replace(/^\/+/, "");
  for (const raw of isExcluded) {
    if (hasTraversal(raw)) continue;
    const folder = cleanPath(raw.trim());
    if (!folder) continue;
    if (target === folder || target.startsWith(`${folder}/`)) return true;
  }
  return false;
}

/**
 * The topmost folder of a path, or `null` for a file at the root.
 */
export function topFolder(path: string): string | null {
  const cleaned = cleanPath(path);
  if (!cleaned) return null;
  const parts = cleaned.split("/");
  return parts.length > 1 ? parts[0] : null;
}

interface Overflow {
  /** The top folder the majority comes from. */
  folder: string;
  /** How many hits come from it. */
  share: number;
  /** How many there are in total. */
  total: number;
}

/**
 * Does a single folder swamp the mentions for one verse?
 *
 * The "exclude folder from the mention search" setting is the one you need
 * first in a vault that has grown — and it ships empty. One import can bring
 * thousands of references (see the README) and drown out the few from actual
 * study, and nothing in the program said there was a switch for it.
 *
 * Reported only from `minimum` hits upwards, and only when one folder supplies
 * more than `share` of them: with three mentions from two folders nothing is
 * swamped, and a hint that always fires gets clicked away.
 */
export function coveringFolder(
  paths: string[],
  minimum = 8,
  share = 0.6,
  ignoredFolders: string[] = [],
): Overflow | null {
  if (paths.length < minimum) return null;

  const counted = new Map<string, number>();
  for (const path of paths) {
    const folder = topFolder(path);
    if (folder) counted.set(folder, (counted.get(folder) ?? 0) + 1);
  }

  let best: Overflow | null = null;
  for (const [folder, count] of counted) {
    if (count <= (best?.share ?? 0)) continue;
    best = { folder, share: count, total: paths.length };
  }

  if (!best || best.share <= paths.length * share) return null;
  if (isInsideExcludedFolder(best.folder, ignoredFolders)) return null;
  return best;
}

/**
 * The chapter a file in the Bible folder holds, or `null` for any other file.
 *
 * For the way back from a chapter file opened as text — from Obsidian's search,
 * the file list or a bookmark — to the reader. Folder and file are compared in
 * NFC, as macOS hands names out decomposed.
 */
export function chapterOfPath(
  path: string,
  bibleFolder: string = DEFAULT_BIBLE_FOLDER,
): { book: BibleBook; chapter: number } | null {
  if (!isInsideBibleFolder(path, bibleFolder)) return null;
  const basis = cleanPath(bibleFolder);
  const parts = normalizePath(path).replace(/^\/+/, "").slice(basis.length + 1).split("/");
  if (parts.length !== 2) return null;
  const [folder, file] = parts;
  const book = BIBLE_BOOKS.find((b) => normalizePath(b.folder) === folder);
  if (!book) return null;
  const name = normalizePath(book.name);
  if (book.chapters === 1 && file === `${name}.md`) return { book, chapter: 1 };
  const numbered = new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} (\\d+)\\.md$`).exec(file);
  if (!numbered) return null;
  const chapter = Number(numbered[1]);
  return chapter >= 1 && chapter <= book.chapters ? { book, chapter } : null;
}
