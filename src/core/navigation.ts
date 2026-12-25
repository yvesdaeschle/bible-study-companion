import type { BibleBook } from "./types";
import { bookByNumber } from "../data/bibleBooks";

/**
 * Paging across chapter and book boundaries.
 *
 * At the end of 1. Mose 50 it continues into 2. Mose 1, and at the start of
 * 2. Mose 1 back to 1. Mose 50. Only at the two ends of the Bible does it
 * stop.
 */

interface ChapterPosition {
  book: BibleBook;
  chapter: number;
}

export function nextChapter(book: BibleBook, chapter: number): ChapterPosition | null {
  if (chapter < book.chapters) return { book, chapter: chapter + 1 };
  const followingItem = bookByNumber(book.number + 1);
  return followingItem ? { book: followingItem, chapter: 1 } : null;
}

export function previousChapter(book: BibleBook, chapter: number): ChapterPosition | null {
  if (chapter > 1) return { book, chapter: chapter - 1 };
  const previousOne = bookByNumber(book.number - 1);
  return previousOne ? { book: previousOne, chapter: previousOne.chapters } : null;
}
