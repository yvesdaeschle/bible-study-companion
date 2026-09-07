import type { BibleBook } from "./types";
import { BIBLE_BOOKS } from "../data/bibleBooks";

/**
 * Blättern über Kapitel- und Buchgrenzen hinweg.
 *
 * Am Ende von 1. Mose 50 geht es in 2. Mose 1 weiter, am Anfang von
 * 2. Mose 1 zurück nach 1. Mose 50. Nur an den beiden Enden der Bibel
 * ist Schluss.
 */

export interface ChapterPosition {
  book: BibleBook;
  chapter: number;
}

export function nextChapter(book: BibleBook, chapter: number): ChapterPosition | null {
  if (chapter < book.chapters) return { book, chapter: chapter + 1 };
  const naechstes = BIBLE_BOOKS[book.number]; // number ist 1-basiert
  return naechstes ? { book: naechstes, chapter: 1 } : null;
}

export function previousChapter(book: BibleBook, chapter: number): ChapterPosition | null {
  if (chapter > 1) return { book, chapter: chapter - 1 };
  const vorheriges = BIBLE_BOOKS[book.number - 2];
  return vorheriges ? { book: vorheriges, chapter: vorheriges.chapters } : null;
}

/** Fortlaufende Nummer eines Kapitels über die ganze Bibel, 1 bis 1189. */
export function absoluteChapterIndex(book: BibleBook, chapter: number): number {
  let summe = 0;
  for (const b of BIBLE_BOOKS) {
    if (b.number === book.number) return summe + chapter;
    summe += b.chapters;
  }
  return summe;
}
