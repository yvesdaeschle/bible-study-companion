/**
 * Shared types of the core.
 *
 * This file deliberately imports nothing — it only describes shapes.
 */

export type Testament = "OT" | "NT";

export type BookCategory =
  | "pentateuch"
  | "historical"
  | "poetic"
  | "prophetic"
  | "gospels"
  | "acts"
  | "letters"
  | "revelation";

export interface BibleBook {
  /** Canonical number 1–66. */
  readonly number: number;
  /** Full German name, e.g. "1. Mose". */
  readonly name: string;
  /** Short name for display, e.g. "1Mo". */
  readonly shortName: string;
  /** Folder name in the vault, e.g. "01 1. Mose". */
  readonly folder: string;
  readonly chapters: number;
  readonly testament: Testament;
  readonly category: BookCategory;
  /** Lower-case aliases for the fuzzy lookup. */
  readonly abbreviations: readonly string[];
}

/** A contiguous verse range within a single chapter (inclusive). */
export interface VerseRange {
  start: number;
  end: number;
}

/**
 * A parsed scripture reference.
 *
 * `startVerse === null` means the whole chapter. When a verse is given,
 * `endVerse` is never null — for a single verse it equals `startVerse`.
 *
 * `endChapter` is set only when the passage runs past its chapter
 * („1Mo 49:33-50:2“); it is then always greater than `chapter`, and
 * `endVerse` counts in `endChapter`. Absent, the passage ends in `chapter`.
 * Optional on purpose: almost every reference is built for one chapter, and
 * those places stay as they are. Whoever walks the verses of a reference uses
 * `chapterSegments` (core/refRange.ts) rather than `startVerse..endVerse`.
 *
 * `ranges` is set only for disjoint verse lists within a single chapter
 * (e.g. `Psalm 77#1-2, 4`), sorted and merged into canonical reading order.
 * `startVerse` and `endVerse` hold the first range so single-span callers
 * (like jumping to the passage in the reader) land on the first excerpt.
 */
export interface ScriptureRef {
  book: BibleBook;
  chapter: number;
  startVerse: number | null;
  endVerse: number | null;
  endChapter?: number;
  ranges?: readonly VerseRange[];
}
