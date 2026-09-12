import type { BibleBook, BookCategory, HighlightColor, Testament } from "./types";
import { parseChapter } from "./chapterParser";
import { parse as parseHighlights, plain } from "./highlightCodec";

/**
 * Prepares a chapter file for display.
 *
 * Deliberately DOM-free: the view receives finished data and only turns it
 * into elements. That makes it possible to check *what* is displayed without
 * starting a browser or Obsidian.
 */

export interface VerseSegmentVM {
  text: string;
  /** Absent for unhighlighted text. */
  color?: HighlightColor;
  /** Start in the verse's plain text — the basis for selection and highlighting. */
  plainStart: number;
  /** End in the verse's plain text (exclusive). */
  plainEnd: number;
  /** Running index among the verse's highlights, otherwise -1. */
  highlightIndex: number;
}

export interface VerseVM {
  number: number;
  /** Alternating unhighlighted and highlighted pieces, in reading order. */
  segments: VerseSegmentVM[];
  /** Verse text with no markup — for copying, search and quotes. */
  plainText: string;
  /** Position in the source so the write path can target it exactly. */
  textStart: number;
  textEnd: number;
}

export interface ChapterViewModel {
  book: BibleBook;
  chapter: number;
  /** Heading of the view, e.g. "1. Mose 49". */
  title: string;
  testamentLabel: string;
  categoryLabel: string;
  verses: VerseVM[];
}

export const TESTAMENT_LABELS: Record<Testament, string> = {
  OT: "Hebräisch-Aramäische Schriften",
  NT: "Christliche Griechische Schriften",
};

export const CATEGORY_LABELS: Record<BookCategory, string> = {
  pentateuch: "Pentateuch",
  historical: "Geschichtsbücher",
  poetic: "Poetische Bücher",
  prophetic: "Prophetische Bücher",
  gospels: "Evangelien",
  acts: "Apostelgeschichte",
  letters: "Briefe",
  revelation: "Offenbarung",
};

export function buildChapterViewModel(
  book: BibleBook,
  chapter: number,
  markdown: string,
): ChapterViewModel {
  const geparst = parseChapter(markdown);

  const verses: VerseVM[] = geparst.verses.map((verse) => {
    let position = 0;
    let highlights = 0;
    const segments: VerseSegmentVM[] = parseHighlights(verse.text).map((segment) => {
      const start = position;
      position += segment.text.length;
      return {
        text: segment.text,
        ...(segment.color === undefined ? {} : { color: segment.color }),
        plainStart: start,
        plainEnd: position,
        highlightIndex: segment.color ? highlights++ : -1,
      };
    });

    return {
      number: verse.number,
      segments,
      plainText: plain(verse.text),
      textStart: verse.textStart,
      textEnd: verse.textEnd,
    };
  });

  return {
    book,
    chapter,
    title: `${book.name} ${chapter}`,
    testamentLabel: TESTAMENT_LABELS[book.testament],
    categoryLabel: CATEGORY_LABELS[book.category],
    verses,
  };
}
