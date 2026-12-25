import type { BibleBook, BookCategory, Testament } from "./types";
import { parseChapter, type Stanza } from "./chapterParser";

/**
 * Prepares a chapter file for display.
 *
 * Deliberately DOM-free: the view receives finished data and only turns it
 * into elements. That makes it possible to check *what* is displayed without
 * starting a browser or Obsidian.
 */

export interface VerseVM {
  number: number;
  /** The verse text as it stands in the file — for drawing, copying, search and quotes. */
  plainText: string;
  /** Stanza headings (Hebrew letters) with their place in `plainText`; empty for most verses. */
  stanzas: Stanza[];
}

export interface ChapterViewModel {
  book: BibleBook;
  chapter: number;
  /** Heading of the view, e.g. "1. Mose 49". */
  title: string;
  testamentLabel: string;
  categoryLabel: string;
  verses: VerseVM[];
  /**
   * The Psalm's superscription, without its italic markup — `null` where the
   * chapter has none.
   *
   * A string and not a `VerseVM`: it has no number, and that is the point.
   * Notes and the badge hang off a verse, and none of them should reach a
   * superscription.
   */
  superscription: string | null;
}

/**
 * Strips one enclosing pair of asterisks.
 *
 * All 124 superscriptions sit in the file as `*Ein Musikstück von David.*` —
 * italic markup that would otherwise be visible as asterisks in the reader,
 * since the view writes text, not Markdown. The slant comes from the
 * stylesheet instead.
 *
 * A `**…**` is left alone: two asterisks mean something else, and guessing
 * there would alter the wording.
 */
export function withoutItalics(text: string): string {
  const trimmed = text.trim();
  const single =
    trimmed.length >= 2 &&
    trimmed.startsWith("*") &&
    !trimmed.startsWith("**") &&
    trimmed.endsWith("*") &&
    !trimmed.endsWith("**");
  return single ? trimmed.slice(1, -1).trim() : trimmed;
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
  const parsed = parseChapter(markdown);

  const verses: VerseVM[] = parsed.verses.map((verse) => ({
    number: verse.number,
    plainText: verse.text,
    stanzas: verse.stanzas ?? [],
  }));

  return {
    book,
    chapter,
    title: chapterTitle(book, chapter),
    testamentLabel: TESTAMENT_LABELS[book.testament],
    categoryLabel: CATEGORY_LABELS[book.category],
    verses,
    superscription: parsed.superscription ? withoutItalics(parsed.superscription.text) : null,
  };
}

/**
 * What a chapter is called above its text: „Psalm 23“, but „Judas“ for a book of
 * one chapter. The JW Library writes it that way, and „Judas 1“ reads like a
 * verse, since a lone number after such a book is one (`parseReference`).
 */
export function chapterTitle(book: BibleBook, chapter: number): string {
  return book.chapters === 1 ? book.name : `${book.name} ${chapter}`;
}
