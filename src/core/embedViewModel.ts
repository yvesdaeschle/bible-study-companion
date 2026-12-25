import type { ScriptureRef } from "./types";
import { formatRef } from "./referenceParser";
import { parseChapter, extractVerseRange } from "./chapterParser";
import { MAX_VERSE, endChapterOf, mergeRanges } from "./refRange";

/**
 * Contents of a scripture card.
 *
 * As with the chapter view, only the model is produced here; building the
 * elements is the renderer's job. That makes it possible to check *what* is on
 * the card without starting Obsidian.
 */

interface EmbedVerseVM {
  /** The chapter the verse stands in — differs from `ref.chapter` only across chapters. */
  chapter: number;
  number: number;
  /** Verse text as it stands in the file. */
  text: string;
}

export interface ScriptureEmbedVM {
  ref: ScriptureRef;
  /** The card's heading, e.g. "1. Mose 49:14, 15". */
  title: string;
  verses: EmbedVerseVM[];
  /** Requested verses that do not exist in the (first) chapter. */
  missing: number[];
  /**
   * Across chapters: what is missing after the first chapter, already worded —
   * „50:3“ for a verse, „1. Mose 50“ for a chapter file that is not there.
   */
  missingLater: string[];
}

/**
 * The card's model.
 *
 * `chapterMarkdown` is the passage's first chapter. A passage across chapters
 * („1Mo 49:33-50:2“) also needs the following ones: `laterChapters` holds
 * their text by chapter number, `null` or absent where the file is missing.
 * The first chapter is read to its end — its last verse is whatever the file
 * holds.
 */
export function buildEmbedViewModel(
  ref: ScriptureRef,
  chapterMarkdown: string,
  laterChapters: ReadonlyMap<number, string | null> = new Map(),
): ScriptureEmbedVM {
  if (ref.ranges && ref.ranges.length > 0) {
    const requested = mergeRanges(ref.ranges);
    const chapter = parseChapter(chapterMarkdown);
    const found: EmbedVerseVM[] = [];
    const missing: number[] = [];

    for (const range of requested) {
      const slice = extractVerseRange(chapter, range.start, range.end);
      const present = new Set(slice.map((v) => v.number));
      for (const v of slice) {
        found.push({ chapter: ref.chapter, number: v.number, text: v.text });
      }
      for (let n = range.start; n <= range.end; n++) {
        if (!present.has(n)) missing.push(n);
      }
    }

    let displayedRef: ScriptureRef = ref;
    if (found.length > 0) {
      const collapsed = mergeRanges(found.map((v) => ({ start: v.number, end: v.number })));
      displayedRef = {
        book: ref.book,
        chapter: ref.chapter,
        startVerse: collapsed[0].start,
        endVerse: collapsed[0].end,
        ...(collapsed.length > 1 ? { ranges: collapsed } : {}),
      };
    }

    return {
      ref: displayedRef,
      title: formatRef(displayedRef),
      verses: found,
      missing,
      missingLater: [],
    };
  }

  const start = ref.startVerse ?? 1;
  const end = ref.endVerse ?? start;
  const finalChapter = endChapterOf(ref);
  const across = finalChapter > ref.chapter;

  const chapter = parseChapter(chapterMarkdown);
  const found: EmbedVerseVM[] = extractVerseRange(chapter, start, across ? MAX_VERSE : end).map((v) => ({
    chapter: ref.chapter,
    number: v.number,
    text: v.text,
  }));

  const existing = new Set(found.map((v) => v.number));
  const missing: number[] = [];
  if (across) {
    if (found.length === 0) missing.push(start);
  } else {
    for (let n = start; n <= end; n++) if (!existing.has(n)) missing.push(n);
  }

  const missingLater: string[] = [];
  for (let number = ref.chapter + 1; across && number <= finalChapter; number++) {
    const markdown = laterChapters.get(number);
    if (markdown === null || markdown === undefined) {
      missingLater.push(`${ref.book.name} ${number}`);
      continue;
    }
    const last = number === finalChapter ? end : MAX_VERSE;
    const verses = extractVerseRange(parseChapter(markdown), 1, last);
    const here = new Set(verses.map((v) => v.number));
    if (number === finalChapter) {
      for (let n = 1; n <= end; n++) if (!here.has(n)) missingLater.push(`${number}:${n}`);
    } else if (verses.length === 0) {
      missingLater.push(`${ref.book.name} ${number}`);
    }
    for (const v of verses) found.push({ chapter: number, number: v.number, text: v.text });
  }

  // The span actually found decides the heading: if it was clipped at the end
  // of the chapter, the card should not promise more than it shows.
  let displayedRef: ScriptureRef = ref;
  if (found.length > 0) {
    const first = found[0];
    const last = found[found.length - 1];
    displayedRef = { book: ref.book, chapter: first.chapter, startVerse: first.number, endVerse: last.number };
    if (last.chapter > first.chapter) displayedRef.endChapter = last.chapter;
  }

  return {
    ref: displayedRef,
    title: formatRef(displayedRef),
    verses: found,
    missing,
    missingLater,
  };
}
