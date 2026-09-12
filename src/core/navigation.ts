import type { BibleBook } from "./types";
import { BIBLE_BOOKS, bookByNumber } from "../data/bibleBooks";

/**
 * Blättern über Kapitel- und Buchgrenzen hinweg.
 *
 * Am Ende from 1. Mose 50 geht es in 2. Mose 1 weiter, am Anfang from
 * 2. Mose 1 zurück nach 1. Mose 50. Nur an den beiden Enden der Bibel
 * ist Schluss.
 */

export interface ChapterPosition {
  book: BibleBook;
  chapter: number;
}

export function nextChapter(book: BibleBook, chapter: number): ChapterPosition | null {
  if (chapter < book.chapters) return { book, chapter: chapter + 1 };
  const naechstes = bookByNumber(book.number + 1);
  return naechstes ? { book: naechstes, chapter: 1 } : null;
}

export function previousChapter(book: BibleBook, chapter: number): ChapterPosition | null {
  if (chapter > 1) return { book, chapter: chapter - 1 };
  const vorheriges = bookByNumber(book.number - 1);
  return vorheriges ? { book: vorheriges, chapter: vorheriges.chapters } : null;
}

/** Fortlaufende Nummer eines Kapitels über die ganze Bibel, 1 to 1189. */
export function absoluteChapterIndex(book: BibleBook, chapter: number): number {
  let summe = 0;
  for (const b of BIBLE_BOOKS) {
    if (b.number === book.number) return summe + chapter;
    summe += b.chapters;
  }
  return summe;
}
