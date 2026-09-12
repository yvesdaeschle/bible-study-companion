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
  /**
   * Steht im Vault Bibeltext in dieser Sprache?
   *
   * Die Matrix hält weitere Sprachen offen — die Linkerzeugung kennt keine
   * Sprache, und mehr braucht es dafür nicht. Der Bibeltext kommt aber aus
   * den Kapiteldateien des Vaults, und die sind deutsch. Der Einstellungs-Tab
   * zählte trotzdem alle vier auf: wer Englisch wählte, bekam deutschen
   * Verstext mit dem Kürzel „NWT" darüber und englische Links daneben.
   * Angeboten wird jetzt nur, was auch geliefert werden kann.
   */
  active: boolean;
}

export const LANGUAGES: Record<LanguageCode, LanguageConfig> = {
  de: { wtSymbol: "X", wolBase: "/de/wol/b/r10/lp-x/", bibleSymbol: "nwtsty", label: "Deutsch", translation: "NWÜ", active: true },
  en: { wtSymbol: "E", wolBase: "/en/wol/b/r1/lp-e/", bibleSymbol: "nwtsty", label: "English", translation: "NWT", active: false },
  es: { wtSymbol: "S", wolBase: "/es/wol/b/r4/lp-s/", bibleSymbol: "nwtsty", label: "Español", translation: "TNM", active: false },
  fr: { wtSymbol: "F", wolBase: "/fr/wol/b/r30/lp-f/", bibleSymbol: "nwtsty", label: "Français", translation: "TMN", active: false },
};

/** Die Sprachen, für die es im Vault auch Bibeltext gibt. */
export function aktiveSprachen(): LanguageCode[] {
  return (Object.keys(LANGUAGES) as LanguageCode[]).filter((code) => LANGUAGES[code].active);
}

export const DEFAULT_LANGUAGE: LanguageCode = "de";

function pad(value: number, stellen: number): string {
  return String(value).padStart(stellen, "0");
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
export function jwLibraryUrl(ref: ScriptureRef, language: LanguageCode = DEFAULT_LANGUAGE): string {
  const config = LANGUAGES[language];
  const start = ref.startVerse ?? 1;
  const end = ref.endVerse ?? start;

  const from = bibleCode(ref.book.number, ref.chapter, start);
  const area = end > start ? `${from}-${bibleCode(ref.book.number, ref.chapter, end)}` : from;

  return `jwlibrary:///finder?bible=${area}&wtlocale=${config.wtSymbol}`;
}

/**
 * Link in die Watchtower Online Library, mit geöffnetem Studienbereich.
 */
export function wolUrl(ref: ScriptureRef, language: LanguageCode = DEFAULT_LANGUAGE): string {
  const config = LANGUAGES[language];
  const verse = ref.startVerse ?? 1;
  return (
    `https://wol.jw.org${config.wolBase}${config.bibleSymbol}/${ref.book.number}/${ref.chapter}` +
    `#study=discover&v=${ref.book.number}:${ref.chapter}:${verse}`
  );
}

/** Kürzel der Übersetzung, z. B. "NWÜ". */
export function translationLabel(language: LanguageCode = DEFAULT_LANGUAGE): string {
  return LANGUAGES[language].translation;
}
