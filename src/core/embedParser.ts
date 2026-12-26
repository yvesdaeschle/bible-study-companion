import type { ScriptureRef, VerseRange } from "./types";
import { DASH, TRAILING_SIGN, findBook, parseReference } from "./referenceParser";
import { MAX_VERSE, mergeRanges } from "./refRange";

/**
 * Recognises Bible embeds.
 *
 * Obsidian cannot resolve a verse range in `![[…]]`: `![[1. Mose 49#14-15]]`
 * looks for a heading named „14-15“ and finds nothing. This file decides which
 * embeds the plugin renders itself instead.
 *
 * Every spelling that holds elsewhere is recognised, plus comma-separated
 * verse lists within a single chapter (as in Stage Mode):
 *
 *     ![[1. Mose 49#14-15]]   ![[1Mo 49:14-15]]
 *     ![[Matthäus 24#14]]     ![[Genesis 49#14-15]]
 *     ![[Psalm 77#1-2, 4]]    ![[Judas#1, 3-5]]
 *     ![[1. Mose 49#33-50:2]] ![[1Mo 49:33-50:2]]    (across chapters)
 *
 * An embed without a verse is deliberately not recognised. `![[1. Mose 49]]`
 * means the whole chapter — Obsidian should go on embedding that itself rather
 * than us building a card with fifty verses.
 */

const MULTI_CHAPTER_LIST = /^((?:\d\s*\.?\s*)?[^\d#]+?)\s*(\d+)\s*[:,.#]\s*(.+)$/;
const SINGLE_CHAPTER_HASH_LIST = /^((?:\d\s*\.?\s*)?[^\d#]+?)\s*#\s*(.+)$/;
const SINGLE_CHAPTER_SPACE_LIST = /^((?:\d\s*\.?\s*)?[^\d#]+?)\s+(.+)$/;
const VERSE_PART = new RegExp(`^(\\d+)(?:\\s*${DASH}\\s*(\\d+))?$`);

function parseVerseList(spec: string): VerseRange[] | null {
  const parts = spec.split(",");
  if (parts.length < 2) return null;

  const ranges: VerseRange[] = [];
  for (const rawPart of parts) {
    const part = rawPart.trim();
    const match = VERSE_PART.exec(part);
    if (!match) return null;
    const start = Number(match[1]);
    const end = match[2] === undefined ? start : Number(match[2]);
    if (start < 1 || start > MAX_VERSE || end < start || end > MAX_VERSE) return null;
    ranges.push({ start, end });
  }
  return mergeRanges(ranges);
}

function normalize(input: string): string {
  return input.replace(/[\u200B\uFEFF]/g, "").replace(/\s+/g, " ").trim();
}

function matchSingleChapterList(cleaned: string, pattern: RegExp): ScriptureRef | null {
  const match = pattern.exec(cleaned);
  if (!match) return null;
  const bookText = match[1].trim();
  if (TRAILING_SIGN.test(bookText)) return null;
  const book = findBook(bookText);
  if (!book || book.chapters !== 1) return null;
  const ranges = parseVerseList(match[2]);
  if (!ranges) return null;
  return toScriptureRef(book, 1, ranges);
}

/**
 * Parses comma-separated verses/ranges within one chapter (`Psalm 77#1-2, 4`,
 * `Judas#1, 3-5`). Cross-chapter lists stay rejected so `49:33-50:2, 50:4` is
 * left untouched.
 */
function parseMultiRangeTarget(input: string): ScriptureRef | null {
  const cleaned = normalize(input);
  if (!cleaned.includes(",")) return null;

  const multi = MULTI_CHAPTER_LIST.exec(cleaned);
  if (multi) {
    const bookText = multi[1].trim();
    if (TRAILING_SIGN.test(bookText)) return null;
    const book = findBook(bookText);
    if (!book) return null;
    const chapter = Number(multi[2]);
    if (!Number.isInteger(chapter) || chapter < 1 || chapter > book.chapters) return null;
    const ranges = parseVerseList(multi[3]);
    if (!ranges) return null;
    return toScriptureRef(book, chapter, ranges);
  }

  return (
    matchSingleChapterList(cleaned, SINGLE_CHAPTER_HASH_LIST) ??
    matchSingleChapterList(cleaned, SINGLE_CHAPTER_SPACE_LIST)
  );
}

function toScriptureRef(
  book: ScriptureRef["book"],
  chapter: number,
  ranges: VerseRange[],
): ScriptureRef {
  const first = ranges[0];
  return ranges.length > 1
    ? { book, chapter, startVerse: first.start, endVerse: first.end, ranges }
    : { book, chapter, startVerse: first.start, endVerse: first.end };
}

/**
 * Reads an embed's target.
 *
 * `target` is the text between the brackets, i.e. without `![[` and `]]`.
 * Display text after the pipe is cut off.
 */
export function parseEmbedTarget(target: string): ScriptureRef | null {
  if (!target) return null;

  const withoutAlias = target.split(/\\?\|/)[0].trim();
  if (!withoutAlias) return null;

  // Before `parseReference`: for single-chapter books, `Judas#1, 3` or
  // `Judas 1, 3-5` would otherwise match `chapter=1, verse=3` via the German
  // comma rule instead of listing verses 1 and 3.
  const cleaned = normalize(withoutAlias);
  const singleChapterList = cleaned.includes(",")
    ? (matchSingleChapterList(cleaned, SINGLE_CHAPTER_HASH_LIST) ??
        (cleaned.includes(", ") ? matchSingleChapterList(cleaned, SINGLE_CHAPTER_SPACE_LIST) : null))
    : null;

  const reference = singleChapterList ?? parseReference(withoutAlias) ?? parseMultiRangeTarget(withoutAlias);
  // Without a verse it stays Obsidian's own embed.
  if (!reference || reference.startVerse === null) return null;

  return reference;
}
