import type { BibleBook } from "./types";
import type { Mention } from "./mentionScanner";

export interface NoteReference {
  book: BibleBook;
  chapter: number;
  startVerse: number;
  endVerse: number;
  /** Set only for a passage across chapters, see `ScriptureRef`. */
  endChapter?: number;
  occurrenceCount: number;
}

/**
 * Transforms a list of raw mentions from a note into a deduplicated list of
 * NoteReference items.
 *
 * Mentions that reference the exact same passage (same book, chapter,
 * startVerse, endChapter, endVerse) are collapsed into a single NoteReference with an
 * aggregated occurrenceCount.
 *
 * Source order of the first occurrence is preserved.
 *
 * Pure core logic — no Obsidian runtime imports (Constitution Principle I).
 */
export function buildNoteReferences(mentions: Mention[]): NoteReference[] {
  const map = new Map<string, NoteReference>();

  for (const m of mentions) {
    if (!m || m.startVerse === null || m.startVerse === undefined) {
      continue;
    }

    const start = m.startVerse;
    const end = m.endVerse ?? start;
    const key = `${m.book.number}:${m.chapter}:${start}:${m.endChapter ?? m.chapter}:${end}`;

    const existing = map.get(key);
    if (existing) {
      existing.occurrenceCount++;
    } else {
      const reference: NoteReference = {
        book: m.book,
        chapter: m.chapter,
        startVerse: start,
        endVerse: end,
        occurrenceCount: 1,
      };
      if (m.endChapter !== undefined) reference.endChapter = m.endChapter;
      map.set(key, reference);
    }
  }

  return Array.from(map.values());
}
