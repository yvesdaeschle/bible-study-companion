import type { BibleBook, ScriptureRef } from "./types";
import { BIBLE_BOOKS } from "../data/bibleBooks";

/**
 * Reads scripture references out of free text.
 *
 * Recognised forms include:
 *   1. Mose 1:1      1mo 49:14-15     gen 1:1        Psalm 23
 *   1. Mose 49,14    Off 21:3, 4      Mt 24#14       matthaeus 24:14
 *
 * The colon, the German comma, the full stop and Obsidian's hash all count
 * equally as the separator between chapter and verse. A second comma or a
 * hyphen separates the first from the last verse.
 */

/**
 * Normalises a search term: lower case, NFC, umlauts spelled out, everything
 * else stripped.
 *
 * That way "1. Könige", "1koenige", "1 Koenige" and "1KÖNIGE" all hit the same
 * key. The NFC step is not cosmetic: on macOS an umlaut arrives either as one
 * character or as a letter plus a combining diaeresis, depending on where it
 * came from.
 */
export function normalizeBookKey(rohtext: string): string {
  return rohtext
    .normalize("NFC")
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]/g, "");
}

/** Key → book. Built on first access. */
let lookup: Map<string, BibleBook> | null = null;

function getLookup(): Map<string, BibleBook> {
  if (lookup) return lookup;
  const map = new Map<string, BibleBook>();
  for (const book of BIBLE_BOOKS) {
    for (const label of [book.name, book.shortName, ...book.abbreviations]) {
      const key = normalizeBookKey(label);
      // The first book wins, so the order in bibleBooks.ts is what counts.
      if (key && !map.has(key)) map.set(key, book);
    }
  }
  lookup = map;
  return map;
}

/**
 * Looks a book up by name, short name or alias.
 *
 * If the exact lookup fails, a prefix search takes over for partial input like
 * "matth" or "offenb". Ambiguous prefixes resolve deterministically: shortest
 * key, and on a tie the lowest book number.
 */
export function findBook(rohtext: string): BibleBook | null {
  const key = normalizeBookKey(rohtext);
  if (!key) return null;

  const map = getLookup();
  const exakt = map.get(key);
  if (exakt) return exakt;

  let match: BibleBook | null = null;
  let bestLength = Number.POSITIVE_INFINITY;
  for (const [kandidat, book] of map) {
    if (!kandidat.startsWith(key)) continue;
    if (
      kandidat.length < bestLength ||
      (kandidat.length === bestLength && match !== null && book.number < match.number)
    ) {
      match = book;
      bestLength = kandidat.length;
    }
  }
  return match;
}

/**
 * Book part, chapter, optional verse and optional end verse.
 *
 * The book part is deliberately lazy (`[^\d]+?`): it may take leading digits
 * along ("1. Mose") but has to end before the chapter.
 */
const REFERENZ =
  /^\s*((?:\d\s*\.?\s*)?[^\d]+?)\s*(\d+)(?:\s*[:,.#]\s*(\d+)(?:\s*(?:[-–—]|,)\s*(\d+))?)?\s*$/;

/**
 * The highest verse number in the Bible — Psalm 119 has 176.
 *
 * Without an upper bound every number counted as a verse. A
 * `[[1. Mose 1#1-500000]]` — a typo, a year, a range carried over from an
 * import — made `mentionKeys` build half a million keys and put just as many
 * entries into the index. The chapter had always been checked against
 * `book.chapters`; the verse had no equivalent.
 */
const MAX_VERSE = 200;

/**
 * Verse range of a single-chapter book without a chapter number: „Judas 3-5“.
 *
 * `REFERENZ` requires a separator before a verse range (`49:14-15`); without a
 * chapter number there is none, so the expression does not match at all.
 * `[[Judas#3-5]]` is affected too — exactly the form Obsidian itself writes
 * when you link a range inside `Judas.md`.
 *
 * Deliberately its own expression rather than a loosening of `REFERENZ`: there
 * „1. Mose 49-14“ would suddenly be a chapter range instead of a typo. Here
 * the result is discarded as soon as the book has more than one chapter.
 */
const SINGLE_CHAPTER_RANGE =
  /^\s*((?:\d\s*\.?\s*)?[^\d]+?)\s*(\d+)\s*(?:[-–—]|,)\s*(\d+)\s*$/;

function singleChapterRange(input: string): ScriptureRef | null {
  const match = SINGLE_CHAPTER_RANGE.exec(input);
  if (!match) return null;

  const book = findBook(match[1].trim());
  if (!book || book.chapters !== 1) return null;

  const startVerse = Number(match[2]);
  const readEnd = Number(match[3]);
  if (startVerse < 1 || startVerse > MAX_VERSE || readEnd > MAX_VERSE) return null;

  return {
    book,
    chapter: 1,
    startVerse,
    endVerse: readEnd < startVerse ? startVerse : readEnd,
  };
}

/**
 * Reads one scripture reference. Returns `null` when nothing sensible comes
 * out — unknown book, chapter outside the book, verse number beyond what is
 * possible, empty text.
 */
export function parseReference(input: string): ScriptureRef | null {
  if (!input || !input.trim()) return null;

  const eingedampft = input.replace(/\s+/g, " ");

  const match = REFERENZ.exec(eingedampft);
  if (!match) return singleChapterRange(eingedampft);

  const bookText = match[1].trim();
  // A sign immediately before the chapter number is not part of the book name.
  // Without this check "1. Mose -1:1" would become "1. Mose 1:1", because
  // normalisation simply strips the minus — a typo must not silently turn into
  // a different reference.
  if (/[-–—+]$/.test(bookText)) return null;

  const book = findBook(bookText);
  if (!book) return null;

  const erste = Number(match[2]);
  if (!Number.isInteger(erste) || erste < 1) return null;

  /*
   * A book with only one chapter is cited without a chapter number.
   *
   * „Judas 5“ means verse 5, not chapter 5 — that is how the publications
   * write it, and how Obsidian writes `[[Judas#5]]`. Before, the number ran
   * into the chapter check and the reference was simply unreadable: neither as
   * a mention nor as an embed.
   *
   * The written-out form („Judas 1:5“) stays valid alongside it — the ordinary
   * path below handles that.
   */
  if (book.chapters === 1 && match[3] === undefined) {
    if (erste > MAX_VERSE) return null;
    return { book, chapter: 1, startVerse: erste, endVerse: erste };
  }

  const chapter = erste;
  if (chapter > book.chapters) return null;

  if (match[3] === undefined) {
    return { book, chapter, startVerse: null, endVerse: null };
  }

  const startVerse = Number(match[3]);
  if (startVerse < 1 || startVerse > MAX_VERSE) return null;

  let endVerse = match[4] === undefined ? startVerse : Number(match[4]);
  if (endVerse > MAX_VERSE) return null;
  // Reversed ranges ("49:15-14") are typos, not a reason to fail.
  if (endVerse < startVerse) endVerse = startVerse;

  return { book, chapter, startVerse, endVerse };
}

/**
 * Writes a scripture reference out in full.
 *
 * Follows the style of the Watchtower publications: two consecutive verses are
 * listed with a comma ("49:14, 15"), longer spans with a hyphen ("1:1-3").
 */
export function formatRef(ref: ScriptureRef, short = false): string {
  const name = short ? ref.book.shortName : ref.book.name;

  // A one-chapter book is cited without a chapter number: „Ob 5“, not
  // „Ob 1:5“. Before, the 1 appeared everywhere — in card titles, in a link's
  // display text, in the source line of a quote.
  const reference = ref.book.chapters === 1 ? "" : `${ref.chapter}:`;
  if (ref.startVerse === null) {
    return ref.book.chapters === 1 ? name : `${name} ${ref.chapter}`;
  }

  const end = ref.endVerse ?? ref.startVerse;
  if (end === ref.startVerse) return `${name} ${reference}${ref.startVerse}`;
  if (end === ref.startVerse + 1) {
    return `${name} ${reference}${ref.startVerse}, ${end}`;
  }
  return `${name} ${reference}${ref.startVerse}-${end}`;
}
