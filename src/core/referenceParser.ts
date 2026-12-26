import type { BibleBook, ScriptureRef } from "./types";
import { BIBLE_BOOKS } from "../data/bibleBooks";
import { MAX_VERSE } from "./refRange";

/**
 * Reads scripture references out of free text.
 *
 * Recognised forms include:
 *   1. Mose 1:1      1mo 49:14-15     gen 1:1        Psalm 23
 *   1. Mose 49,14    Off 21:3, 4      Mt 24#14       matthaeus 24:14
 *   1Mo 49:33-50:2   1. Mose 49#33-50:2
 *
 * The colon, the German comma, the full stop and Obsidian's hash all count
 * equally as the separator between chapter and verse. A second comma or a
 * hyphen separates the first from the last verse.
 *
 * A passage across a chapter boundary needs the dash and a colon in its end:
 * „49:33-50:2“. The comma never starts one — „49:33, 50:2“ is a list of two
 * passages — and neither does a full stop, so „Ps 3:1-4.6“ stays unreadable
 * instead of turning into Psalm 3:1 to 4:6.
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
export function normalizeBookKey(rawText: string): string {
  return rawText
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
export function findBook(rawText: string): BibleBook | null {
  const key = normalizeBookKey(rawText);
  // A number alone names no book: without this "3:16" became 3. Mose 16 by prefix.
  if (!key || /^\d+$/.test(key)) return null;

  const map = getLookup();
  const exact = map.get(key);
  if (exact) return exact;
  if (key.length < 2) return null;

  let match: BibleBook | null = null;
  let bestLength = Number.POSITIVE_INFINITY;
  for (const [candidate, book] of map) {
    if (!candidate.startsWith(key)) continue;
    if (
      candidate.length < bestLength ||
      (candidate.length === bestLength && match !== null && book.number < match.number)
    ) {
      match = book;
      bestLength = candidate.length;
    }
  }
  return match;
}

/**
 * Book part, chapter, optional verse and optional end.
 *
 * Groups: 1 book, 2 chapter, 3 verse, 4 and 5 end chapter and end verse of a
 * passage across chapters, 6 end verse in the same chapter.
 *
 * The book part is deliberately lazy (`[^\d]+?`): it may take leading digits
 * along ("1. Mose") but has to end before the chapter.
 */
/** Hyphen, en dash, em dash, hyphen (U+2010), non-breaking hyphen (U+2011), figure dash (U+2012), minus sign (U+2212). */
const DASH_CHARS = "-–—\\u2010\\u2011\\u2012\\u2212";
export const DASH = `[${DASH_CHARS}]`;
export const TRAILING_SIGN = new RegExp(`[${DASH_CHARS}+]$`);

const REFERENZ = new RegExp(
  `^\\s*((?:\\d\\s*\\.?\\s*)?[^\\d]+?)\\s*(\\d+)(?:\\s*([:,.#])\\s*(\\d+)(?:\\s*(?:${DASH}\\s*(\\d+)\\s*[:#]\\s*(\\d+)|(${DASH}|,)\\s*(\\d+)))?)?\\s*$`,
);

/*
 * MAX_VERSE (core/refRange.ts): the highest verse number in the Bible.
 *
 * Without an upper bound every number counted as a verse. A
 * `[[1. Mose 1#1-500000]]` — a typo, a year, a range carried over from an
 * import — made `mentionKeys` build half a million keys and put just as many
 * entries into the index. The chapter had always been checked against
 * `book.chapters`; the verse had no equivalent.
 */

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
const SINGLE_CHAPTER_RANGE = new RegExp(
  `^\\s*((?:\\d\\s*\\.?\\s*)?[^\\d]+?)\\s*(\\d+)\\s*(${DASH}|,)\\s*(\\d+)\\s*$`,
);

function singleChapterRange(input: string): ScriptureRef | null {
  const match = SINGLE_CHAPTER_RANGE.exec(input);
  if (!match) return null;

  const bookText = match[1].trim();
  if (TRAILING_SIGN.test(bookText)) return null;
  const book = findBook(bookText);
  if (!book || book.chapters !== 1) return null;

  const startVerse = Number(match[2]);
  const readEnd = Number(match[4]);
  if (startVerse < 1 || startVerse > MAX_VERSE || readEnd < 1 || readEnd > MAX_VERSE) return null;
  if (match[3] === "," && readEnd !== startVerse + 1) return null;

  return {
    book,
    chapter: 1,
    startVerse,
    endVerse: readEnd < startVerse ? startVerse : readEnd,
  };
}

/**
 * The reference a text selection reads as, or `null` when it reads as none.
 *
 * One place for what the "open at selection" command, the quick-insert prefill
 * and the editor's context menu each did by hand: trim, then parse.
 */
export function selectedReference(selection: string): ScriptureRef | null {
  const text = selection.trim();
  return text ? parseReference(text) : null;
}

/**
 * Reads one scripture reference. Returns `null` when nothing sensible comes
 * out — unknown book, chapter outside the book, verse number beyond what is
 * possible, empty text.
 */
export function parseReference(input: string): ScriptureRef | null {
  if (!input || !input.trim()) return null;

  const eingedampft = input.replace(/[\u200B\uFEFF]/g, "").replace(/\s+/g, " ");
  if (!eingedampft.trim()) return null;

  const match = REFERENZ.exec(eingedampft);
  if (!match) return singleChapterRange(eingedampft);

  const bookText = match[1].trim();
  // A sign immediately before the chapter number is not part of the book name.
  // Without this check "1. Mose -1:1" would become "1. Mose 1:1", because
  // normalisation simply strips the minus — a typo must not silently turn into
  // a different reference.
  if (TRAILING_SIGN.test(bookText)) return null;

  const book = findBook(bookText);
  if (!book) return null;

  const firstNumber = Number(match[2]);
  if (!Number.isInteger(firstNumber) || firstNumber < 1) return null;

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
  const separator = match[3];
  const secondNumber = match[4];

  if (book.chapters === 1 && secondNumber === undefined) {
    if (firstNumber > MAX_VERSE) return null;
    return { book, chapter: 1, startVerse: firstNumber, endVerse: firstNumber };
  }

  // Single-chapter book consecutive verses formatted as „Judas 1, 2“ or „Judas 2, 3“.
  if (
    book.chapters === 1 &&
    separator === "," &&
    secondNumber !== undefined &&
    match[5] === undefined &&
    match[8] === undefined &&
    Number(secondNumber) === firstNumber + 1
  ) {
    return singleChapterRange(eingedampft);
  }

  const chapter = firstNumber;
  if (chapter > book.chapters) return null;

  if (secondNumber === undefined) {
    return { book, chapter, startVerse: null, endVerse: null };
  }

  const startVerse = Number(secondNumber);
  if (startVerse < 1 || startVerse > MAX_VERSE) return null;

  if (match[5] !== undefined) {
    const endChapter = Number(match[5]);
    const endVerse = Number(match[6]);
    if (endVerse < 1 || endVerse > MAX_VERSE) return null;
    // „49:14-49:15“ is an ordinary range written out in full.
    if (endChapter === chapter) {
      return { book, chapter, startVerse, endVerse: Math.max(startVerse, endVerse) };
    }
    // Unlike a reversed verse range, a reversed chapter is no typo one can
    // guess the meaning of: „Ps 23:1-4:6“ names nothing.
    if (endChapter < chapter || endChapter > book.chapters) return null;
    return { book, chapter, startVerse, endVerse, endChapter };
  }

  if (match[8] === undefined) {
    return { book, chapter, startVerse, endVerse: startVerse };
  }
  const readEnd = Number(match[8]);
  if (readEnd < 1 || readEnd > MAX_VERSE) return null;
  if (match[7] === "," && readEnd !== startVerse + 1) return null;
  // Reversed ranges ("49:15-14") are typos, not a reason to fail.
  const endVerse = readEnd < startVerse ? startVerse : readEnd;

  return { book, chapter, startVerse, endVerse };
}

/**
 * Writes a scripture reference out in full.
 *
 * Two consecutive verses are listed with a comma ("49:14, 15"), longer spans
 * with a hyphen ("1:1-3"), a passage across chapters with both chapters
 * ("49:33-50:2").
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

  if (ref.ranges && ref.ranges.length > 1) {
    const body = ref.ranges
      .map((r) => (r.start === r.end ? String(r.start) : `${r.start}-${r.end}`))
      .join(", ");
    return `${name} ${reference}${body}`;
  }
  const end = ref.endVerse ?? ref.startVerse;
  if (ref.endChapter !== undefined && ref.endChapter > ref.chapter) {
    return `${name} ${ref.chapter}:${ref.startVerse}-${ref.endChapter}:${end}`;
  }
  if (end === ref.startVerse) return `${name} ${reference}${ref.startVerse}`;
  if (end === ref.startVerse + 1) {
    return `${name} ${reference}${ref.startVerse}, ${end}`;
  }
  return `${name} ${reference}${ref.startVerse}-${end}`;
}
