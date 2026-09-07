import type { ScriptureRef } from "./types";

/**
 * Sprachabhängige Parameter und die daraus gebauten externen Links.
 *
 * Aktiv ist Deutsch. Die übrigen Einträge stehen bereits hier, damit eine
 * weitere Sprache später nur noch ausgewählt und nicht mehr eingebaut werden
 * muss — die Linkerzeugung selbst kennt keine Sprache.
 */

export type LanguageCode = "de" | "en" | "es" | "fr";

export interface LanguageConfig {
  /** Symbol der Wachtturm-Gesellschaft, Parameter `wtlocale`. */
  wtSymbol: string;
  /** Basispfad der Online-Bibliothek. */
  wolBase: string;
  /** Kürzel der Bibelausgabe im WOL-Pfad. */
  bibleSymbol: string;
  /** Anzeigename der Sprache. */
  label: string;
  /** Kürzel der Übersetzung für Karten und Zitate. */
  translation: string;
}

export const LANGUAGES: Record<LanguageCode, LanguageConfig> = {
  de: { wtSymbol: "X", wolBase: "/de/wol/b/r10/lp-x/", bibleSymbol: "nwtsty", label: "Deutsch", translation: "NWÜ" },
  en: { wtSymbol: "E", wolBase: "/en/wol/b/r1/lp-e/", bibleSymbol: "nwtsty", label: "English", translation: "NWT" },
  es: { wtSymbol: "S", wolBase: "/es/wol/b/r4/lp-s/", bibleSymbol: "nwtsty", label: "Español", translation: "TNM" },
  fr: { wtSymbol: "F", wolBase: "/fr/wol/b/r30/lp-f/", bibleSymbol: "nwtsty", label: "Français", translation: "TMN" },
};

export const DEFAULT_LANGUAGE: LanguageCode = "de";

function pad(wert: number, stellen: number): string {
  return String(wert).padStart(stellen, "0");
}

/**
 * Achtstelliger Verscode der JW Library: BBKKKVVV.
 * Beispiel: 1. Mose 1:10 → "01001010".
 */
export function bibleCode(bookNumber: number, chapter: number, verse: number): string {
  return pad(bookNumber, 2) + pad(chapter, 3) + pad(verse, 3);
}

/**
 * Deep Link in die JW-Library-App.
 *
 * Ein Versbereich wird als "vonCode-bisCode" übergeben; ein Einzelvers
 * bleibt ein einzelner Code.
 */
export function jwLibraryUrl(ref: ScriptureRef, sprache: LanguageCode = DEFAULT_LANGUAGE): string {
  const config = LANGUAGES[sprache];
  const start = ref.startVerse ?? 1;
  const ende = ref.endVerse ?? start;

  const von = bibleCode(ref.book.number, ref.chapter, start);
  const bereich = ende > start ? `${von}-${bibleCode(ref.book.number, ref.chapter, ende)}` : von;

  return `jwlibrary:///finder?bible=${bereich}&wtlocale=${config.wtSymbol}`;
}

/**
 * Link in die Watchtower Online Library, mit geöffnetem Studienbereich.
 */
export function wolUrl(ref: ScriptureRef, sprache: LanguageCode = DEFAULT_LANGUAGE): string {
  const config = LANGUAGES[sprache];
  const vers = ref.startVerse ?? 1;
  return (
    `https://wol.jw.org${config.wolBase}${config.bibleSymbol}/${ref.book.number}/${ref.chapter}` +
    `#study=discover&v=${ref.book.number}:${ref.chapter}:${vers}`
  );
}

/** Kürzel der Übersetzung, z. B. "NWÜ". */
export function translationLabel(sprache: LanguageCode = DEFAULT_LANGUAGE): string {
  return LANGUAGES[sprache].translation;
}
