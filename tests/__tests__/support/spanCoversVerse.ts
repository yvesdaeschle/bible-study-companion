import type { BibleBook } from "../../../src/core/types";
import { endChapterOf, type VerseSpan } from "../../../src/core/refRange";

/** Test helper: does the passage cover this verse? */
export function spanCoversVerse(span: VerseSpan, book: BibleBook, chapter: number, verse: number): boolean {
  if (span.book.number !== book.number || span.startVerse === null) return false;
  const start = span.startVerse;
  const end = span.endVerse ?? start;
  const finalChapter = endChapterOf(span);
  if (chapter < span.chapter || chapter > finalChapter) return false;
  if (finalChapter === span.chapter) return verse >= start && verse <= end;
  if (chapter === span.chapter) return verse >= start;
  if (chapter === finalChapter) return verse <= end;
  return verse >= 1;
}
