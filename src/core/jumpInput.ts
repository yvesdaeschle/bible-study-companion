import { BIBLE_BOOKS } from "../data/bibleBooks";
import { DASH, TRAILING_SIGN, findBook, normalizeBookKey, parseReference } from "./referenceParser";
import type { BibleBook, ScriptureRef } from "./types";

/**
 * Reads what a reader types into the reader's „Springen“ box.
 *
 * More forgiving than `parseReference`, which also reads the vault and must not
 * find a reference where none was meant. Here a person asks to go somewhere, so
 * the box also takes what the JW Library search takes:
 *
 * - a book on its own („Judas“, „Offenb“) opens its first chapter;
 * - one slip in the book's name („Johanes 3:16“) is forgiven;
 * - a bare chapter or chapter and verse („23“, „3:16“) means the book on screen.
 *
 * When the book is known but the chapter is not in it, `problem` says so in
 * words the reader can act on.
 */
interface JumpResult {
  ref: ScriptureRef | null;
  problem?: string;
}

/** Chapter, optionally verse and range/cross-chapter tail, or a single-chapter verse range. */
const BARE_CHAPTER = new RegExp(
  `^\\s*(\\d+)(?:\\s*([:,.#])\\s*(\\d+)(?:\\s*(${DASH}\\s*\\d+\\s*[:#]\\s*\\d+|(?:${DASH}|,)\\s*\\d+))?|\\s*((?:${DASH}|,)\\s*\\d+))?\\s*$`,
);

/** A book part (perhaps with a leading number) and whatever follows it. */
const BOOK_AND_REST = /^\s*((?:\d\s*\.?\s*)?[^\d]+?)\s*(\d.*)?$/;

function cleanInput(input: string): string {
  return input.replace(/[\u200B\uFEFF]/g, "").replace(/\s+/g, " ").trim();
}

export function parseJumpInput(input: string, current: BibleBook): JumpResult {
  const text = cleanInput(input);
  if (!text) return { ref: null };

  const bare = BARE_CHAPTER.exec(text);
  if (bare) return withinBook(current, bare[1], bare[2], bare[3], bare[4], bare[5]);

  return parseLenient(text);
}

/**
 * The forgiving reading without the book on screen: strict first, then a book
 * named on its own, then one slip in the book's name. For the quick-insert
 * dialog, which shows what it read before anything is inserted.
 */
export function parseLenient(input: string): JumpResult {
  const text = cleanInput(input);
  if (!text) return { ref: null };

  const strict = parseReference(text);
  if (strict) return { ref: strict };

  const parts = BOOK_AND_REST.exec(text);
  if (!parts) return { ref: null };
  const bookText = parts[1].trim();
  if (TRAILING_SIGN.test(bookText)) return { ref: null };
  const rest = parts[2]?.trim() ?? "";
  const book = findBook(bookText) ?? closestBook(bookText);
  if (!book) return { ref: null };

  if (!rest) return { ref: { book, chapter: 1, startVerse: null, endVerse: null } };

  const corrected = parseReference(`${book.name} ${rest}`);
  if (corrected) return { ref: corrected };

  const chapter = /^(\d+)/.exec(rest);
  if (chapter && book.chapters > 1 && Number(chapter[1]) > book.chapters) {
    return { ref: null, problem: chapterProblem(book) };
  }
  return { ref: null };
}

function withinBook(
  book: BibleBook,
  chapterText: string,
  separator?: string,
  verseText?: string,
  rangeTail?: string,
  singleChapterTail?: string,
): JumpResult {
  const chapter = Number(chapterText);
  // In a book of one chapter a lone number or range is verses, as in „Judas 5“, „Judas 5-8“, or „Judas 1, 2“.
  if (book.chapters === 1 && verseText === undefined) {
    return { ref: parseReference(`${book.name} ${chapter}${singleChapterTail ?? ""}`) };
  }
  if (book.chapters === 1 && separator === "," && verseText !== undefined && rangeTail === undefined) {
    return { ref: parseReference(`${book.name} ${chapter}, ${verseText}`) };
  }
  if (singleChapterTail !== undefined) return { ref: null };
  if (chapter < 1) return { ref: null };
  if (chapter > book.chapters) return { ref: null, problem: chapterProblem(book) };
  const tail = verseText === undefined ? "" : `:${verseText}${rangeTail ?? ""}`;
  return { ref: parseReference(`${book.name} ${chapter}${tail}`) };
}

function chapterProblem(book: BibleBook): string {
  return `${book.name} hat ${book.chapters} Kapitel.`;
}

/** Deduplicated `(candidateKey, book)` entries built once for fuzzy lookup. */
let fuzzyCandidates: readonly { candidate: string; book: BibleBook }[] | null = null;
function getFuzzyCandidates(): readonly { candidate: string; book: BibleBook }[] {
  if (fuzzyCandidates) return fuzzyCandidates;
  const list: { candidate: string; book: BibleBook }[] = [];
  for (const book of BIBLE_BOOKS) {
    const seen = new Set<string>();
    for (const label of [book.name, book.shortName, ...book.abbreviations]) {
      const candidate = normalizeBookKey(label);
      if (candidate.length < 4 || seen.has(candidate)) continue;
      seen.add(candidate);
      list.push({ candidate, book });
    }
  }
  fuzzyCandidates = list;
  return list;
}

/**
 * The one book whose name or abbreviation is within one slip of the text — two
 * for longer words. Keys shorter than four letters are left out: at that length
 * every slip lands on another book. Two books equally close count as no answer.
 */
function closestBook(bookText: string): BibleBook | null {
  const key = normalizeBookKey(bookText);
  if (key.length < 4) return null;
  const allowed = key.length > 6 ? 2 : 1;
  let best: BibleBook | null = null;
  let bestDistance = allowed + 1;
  let tie = false;
  for (const { candidate, book } of getFuzzyCandidates()) {
    const distance = editDistance(key, candidate, allowed);
    if (distance < bestDistance) {
      best = book;
      bestDistance = distance;
      tie = false;
    } else if (distance === bestDistance && best !== book) {
      tie = true;
    }
  }
  return best && !tie ? best : null;
}

/**
 * Edit distance with swapped neighbours counting as one step (optimal string
 * alignment). Stops early once every path exceeds `limit`.
 */
function editDistance(a: string, b: string, limit = Infinity): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  const rows: number[][] = [];
  for (let i = 0; i <= a.length; i++) {
    rows.push([i]);
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      if (i === 0) {
        rows[0].push(j);
        continue;
      }
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        value = Math.min(value, rows[i - 2][j - 2] + 1);
      }
      rows[i].push(value);
      rowMin = Math.min(rowMin, value);
    }
    if (i > 0 && rowMin > limit) return limit + 1;
  }
  return rows[a.length][b.length];
}
