import type { ScriptureRef } from "./types";

/**
 * Language-dependent parameters and the external links built from them.
 *
 * German is the active one. The other entries are already here so that a
 * further language later only has to be selected, not built in — link
 * generation itself knows no language.
 */

export type LanguageCode = "de" | "en" | "es" | "fr";

export interface LanguageConfig {
  /** The Watch Tower Society's symbol, the `wtlocale` parameter. */
  wtSymbol: string;
  /** Base path of the online library. */
  wolBase: string;
  /** Abbreviation of the Bible edition in the WOL path. */
  bibleIcon: string;
  /** Display name of the language. */
  label: string;
  /** Abbreviation of the translation, for cards and quotes. */
  translation: string;
  /**
   * Is there Bible text in this language in the vault?
   *
   * The matrix keeps further languages open — link generation knows no
   * language, and nothing more is needed for that. But the Bible text comes
   * from the vault's chapter files, and those are German. The settings tab
   * listed all four anyway: choosing English gave you German verse text with
   * „NWT" above it and English links beside it. Only what can actually be
   * delivered is offered now.
   */
  active: boolean;
}

export const LANGUAGES: Record<LanguageCode, LanguageConfig> = {
  de: { wtSymbol: "X", wolBase: "/de/wol/b/r10/lp-x/", bibleIcon: "nwtsty", label: "Deutsch", translation: "NWÜ", active: true },
  en: { wtSymbol: "E", wolBase: "/en/wol/b/r1/lp-e/", bibleIcon: "nwtsty", label: "English", translation: "NWT", active: false },
  es: { wtSymbol: "S", wolBase: "/es/wol/b/r4/lp-s/", bibleIcon: "nwtsty", label: "Español", translation: "TNM", active: false },
  fr: { wtSymbol: "F", wolBase: "/fr/wol/b/r30/lp-f/", bibleIcon: "nwtsty", label: "Français", translation: "TMN", active: false },
};

/** The languages that actually have Bible text in the vault. */
export function aktiveSprachen(): LanguageCode[] {
  return (Object.keys(LANGUAGES) as LanguageCode[]).filter((code) => LANGUAGES[code].active);
}

export const DEFAULT_LANGUAGE: LanguageCode = "de";

function pad(value: number, refs: number): string {
  return String(value).padStart(refs, "0");
}

/**
 * JW Library's eight-digit verse code: BBCCCVVV.
 * Example: 1. Mose 1:10 → "01001010".
 */
export function bibleCode(bookNumber: number, chapter: number, verse: number): string {
  return pad(bookNumber, 2) + pad(chapter, 3) + pad(verse, 3);
}

/**
 * Deep link into the JW Library app.
 *
 * A verse range is passed as "fromCode-toCode"; a single verse stays a single
 * code.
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
 * Link into the Watchtower Online Library, with the study pane open.
 */
export function wolUrl(ref: ScriptureRef, language: LanguageCode = DEFAULT_LANGUAGE): string {
  const config = LANGUAGES[language];
  const verse = ref.startVerse ?? 1;
  return (
    `https://wol.jw.org${config.wolBase}${config.bibleIcon}/${ref.book.number}/${ref.chapter}` +
    `#study=discover&v=${ref.book.number}:${ref.chapter}:${verse}`
  );
}

/** Abbreviation of the translation, e.g. "NWÜ". */
export function translationLabel(language: LanguageCode = DEFAULT_LANGUAGE): string {
  return LANGUAGES[language].translation;
}
