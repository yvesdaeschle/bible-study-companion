import type { BibleBook } from "./types";
import { BIBLE_BOOKS, bookByNumber } from "../data/bibleBooks";

/**
 * Paging across chapter and book boundaries.
 *
 * At the end of 1. Mose 50 it continues into 2. Mose 1, and at the start of
 * 2. Mose 1 back to 1. Mose 50. Only at the two ends of the Bible does it
 * stop.
 */

export interface ChapterPosition {
  book: BibleBook;
  chapter: number;
}

export function nextChapter(book: BibleBook, chapter: number): ChapterPosition | null {
  if (chapter < book.chapters) return { book, chapter: chapter + 1 };
  const nextItem = bookByNumber(book.number + 1);
  return nextItem ? { book: nextItem, chapter: 1 } : null;
}

export function previousChapter(book: BibleBook, chapter: number): ChapterPosition | null {
  if (chapter > 1) return { book, chapter: chapter - 1 };
  const vorheriges = bookByNumber(book.number - 1);
  return vorheriges ? { book: vorheriges, chapter: vorheriges.chapters } : null;
}

/** A chapter's running number across the whole Bible, 1 to 1189. */
export function absoluteChapterIndex(book: BibleBook, chapter: number): number {
  let summe = 0;
  for (const b of BIBLE_BOOKS) {
    if (b.number === book.number) return summe + chapter;
    summe += b.chapters;
  }
  return summe;
}
