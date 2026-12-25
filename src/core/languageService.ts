/**
 * Languages supported by the plugin.
 *
 * German is the active one. The table keeps further entries open so another
 * language only needs a matching Bible folder and `active: true`.
 */

export type LanguageCode = "de" | "en" | "es" | "fr";

interface LanguageConfig {
  /** Display name of the language. */
  label: string;
  /**
   * Whether Bible text in this language is supported right now.
   * Only active languages are offered in the settings tab.
   */
  active: boolean;
}

export const LANGUAGES: Record<LanguageCode, LanguageConfig> = {
  de: { label: "Deutsch", active: true },
  en: { label: "English", active: false },
  es: { label: "Español", active: false },
  fr: { label: "Français", active: false },
};

/** The languages currently available for selection. */
export function activeLanguages(): LanguageCode[] {
  return (Object.keys(LANGUAGES) as LanguageCode[]).filter((code) => LANGUAGES[code].active);
}

export const DEFAULT_LANGUAGE: LanguageCode = "de";
