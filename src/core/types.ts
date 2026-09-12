/**
 * Gemeinsame Typen des Kerns.
 *
 * Diese Datei importiert bewusst nichts — sie beschreibt nur Formen.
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
  /** Kanonische Nummer 1–66. */
  number: number;
  /** Voller deutscher Name, z. B. "1. Mose". */
  name: string;
  /** Kurzname für die Anzeige, z. B. "1Mo". */
  shortName: string;
  /** Ordnername im Vault, z. B. "01 1. Mose". */
  folder: string;
  chapters: number;
  testament: Testament;
  category: BookCategory;
  /** Kleingeschriebene Aliase für die unscharfe Suche. */
  abbreviations: string[];
}

/**
 * Eine gelesene Bibelstelle.
 *
 * `startVerse === null` bedeutet: ganzes Chapter. Ist ein Vers angegeben,
 * ist `endVerse` niemals null — bei einem Einzelvers gleicht er `startVerse`.
 */
export interface ScriptureRef {
  book: BibleBook;
  chapter: number;
  startVerse: number | null;
  endVerse: number | null;
}

export const HIGHLIGHT_COLORS = ["gelb", "gruen", "blau", "lila", "orange", "rot"] as const;
export type HighlightColor = (typeof HIGHLIGHT_COLORS)[number];

/** Ein Stück Verstext, entweder highlighted oder nicht. */
export interface HighlightSegment {
  text: string;
  /** Fehlt bei unmarkiertem Text. */
  color?: HighlightColor;
  /**
   * Wahr, wenn die Markierung in der Datei without Farbemoji steht (`==Text==`).
   * Solche Highlights gibt es im Vault bereits from Hand; sie behalten beim
   * Zurückschreiben ihre Form, damit Lesen nichts verändert.
   */
  implicitColor?: boolean;
}
