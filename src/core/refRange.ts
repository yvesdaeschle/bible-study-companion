import type { BibleBook, VerseRange } from "./types";

/**
 * Walking the verses of a passage that may cross a chapter boundary.
 *
 * „1Mo 49:33-50:2“ is two pieces: 49:33 to the end of chapter 49, then 50:1
 * to 50:2. Where a chapter ends is not in the book data — only the chapter
 * file knows. So the caller says it (`lastVerseOf`); without an answer the
 * piece runs to `MAX_VERSE`, and whoever reads the verses then simply finds
 * none beyond the last real one.
 */

/** The highest verse number in the Bible — Psalm 119 has 176. */
export const MAX_VERSE = 200;

/** Anything shaped like a passage: a `ScriptureRef` with a verse, a `Mention`. */
export interface VerseSpan {
  book: BibleBook;
  chapter: number;
  startVerse: number | null;
  endVerse: number | null;
  endChapter?: number;
  ranges?: readonly VerseRange[];
}

/** One chapter's part of a passage. */
interface ChapterSegment {
  chapter: number;
  startVerse: number;
  endVerse: number;
}

/** The last verse of a chapter, or `null` when it is not known. */
export type LastVerseOf = (book: BibleBook, chapter: number) => number | null;

/** The chapter the passage ends in. */
export function endChapterOf(span: VerseSpan): number {
  return span.endChapter !== undefined && span.endChapter > span.chapter ? span.endChapter : span.chapter;
}

/** Does the passage run past its first chapter? */
export function spansChapters(span: VerseSpan): boolean {
  return endChapterOf(span) > span.chapter;
}

/**
 * The passage cut into one piece per chapter, in reading order.
 *
 * A passage without a verse is the whole chapter: one piece from 1 to the
 * chapter's last verse.
 */
export function chapterSegments(span: VerseSpan, lastVerseOf?: LastVerseOf): ChapterSegment[] {
  const last = (chapter: number) => {
    const known = lastVerseOf?.(span.book, chapter);
    return known !== null && known !== undefined && known > 0 ? Math.min(known, MAX_VERSE) : MAX_VERSE;
  };

  const start = span.startVerse ?? 1;
  if (span.startVerse === null) return [{ chapter: span.chapter, startVerse: 1, endVerse: last(span.chapter) }];

  if (span.ranges && span.ranges.length > 0) {
    return mergeRanges(span.ranges).map((r) => ({
      chapter: span.chapter,
      startVerse: r.start,
      endVerse: Math.max(r.start, r.end),
    }));
  }

  const end = span.endVerse ?? start;
  const finalChapter = endChapterOf(span);
  if (finalChapter === span.chapter) {
    return [{ chapter: span.chapter, startVerse: start, endVerse: Math.max(start, end) }];
  }

  const segments: ChapterSegment[] = [];
  for (let chapter = span.chapter; chapter <= finalChapter; chapter++) {
    const from = chapter === span.chapter ? start : 1;
    const to = chapter === finalChapter ? end : last(chapter);
    if (to >= from) segments.push({ chapter, startVerse: from, endVerse: to });
  }
  return segments;
}

/** Every verse of the passage as chapter and number, in reading order. */
export function versesOf(span: VerseSpan, lastVerseOf?: LastVerseOf): { chapter: number; verse: number }[] {
  const verses: { chapter: number; verse: number }[] = [];
  for (const segment of chapterSegments(span, lastVerseOf)) {
    for (let verse = segment.startVerse; verse <= segment.endVerse; verse++) {
      verses.push({ chapter: segment.chapter, verse });
    }
  }
  return verses;
}

/**
 * Sorts verse ranges into reading order and merges overlapping or adjacent ones
 * (e.g. `[{4,4}, {1,2}, {3,3}]` → `[{1,4}]`).
 */
export function mergeRanges(ranges: readonly VerseRange[]): VerseRange[] {
  const sorted = [...ranges].sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: VerseRange[] = [];
  for (const range of sorted) {
    const prev = merged[merged.length - 1];
    if (prev && range.start <= prev.end + 1) {
      if (range.end > prev.end) prev.end = range.end;
    } else {
      merged.push({ start: range.start, end: range.end });
    }
  }
  return merged;
}

/**
 * Compares where two passages end: negative when `a` ends first.
 *
 * For a link whose display text names more than its anchor
 * (`[[1. Mose 49#33|1Mo 49:33-50:2]]`) — the longer reading wins.
 */
export function compareEnds(a: VerseSpan, b: VerseSpan): number {
  const chapterDifference = endChapterOf(a) - endChapterOf(b);
  if (chapterDifference !== 0) return chapterDifference;
  return (a.endVerse ?? a.startVerse ?? 0) - (b.endVerse ?? b.startVerse ?? 0);
}
