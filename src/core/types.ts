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
  number: number;
  /** Full German name, e.g. "1. Mose". */
  name: string;
  /** Short name for display, e.g. "1Mo". */
  shortName: string;
  /** Folder name in the vault, e.g. "01 1. Mose". */
  folder: string;
  chapters: number;
  testament: Testament;
  category: BookCategory;
  /** Lower-case aliases for the fuzzy lookup. */
  abbreviations: string[];
}

/**
 * A parsed scripture reference.
 *
 * `startVerse === null` means the whole chapter. When a verse is given,
 * `endVerse` is never null — for a single verse it equals `startVerse`.
 */
export interface ScriptureRef {
  book: BibleBook;
  chapter: number;
  startVerse: number | null;
  endVerse: number | null;
}

export const HIGHLIGHT_COLORS = ["gelb", "gruen", "blau", "lila", "orange", "rot"] as const;
export type HighlightColor = (typeof HIGHLIGHT_COLORS)[number];

/** A piece of verse text, either highlighted or not. */
export interface HighlightSegment {
  text: string;
  /** Absent for unhighlighted text. */
  color?: HighlightColor;
  /**
   * True when the highlight sits in the file without a colour emoji
   * (`==Text==`). Such highlights already exist in the vault by hand; they
   * keep their form on write-back so that reading changes nothing.
   */
  implicitColor?: boolean;
}
