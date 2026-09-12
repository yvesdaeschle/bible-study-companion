import type { ScriptureRef } from "./types";
import type { LanguageCode } from "./languageService";
import { formatRef } from "./referenceParser";
import { parseChapter, extractVerseRange } from "./chapterParser";
import { plain } from "./highlightCodec";
import { jwLibraryUrl, wolUrl, translationLabel } from "./languageService";

/**
 * Contents of a scripture card.
 *
 * As with the chapter view, only the model is produced here; building the
 * elements is the renderer's job. That makes it possible to check *what* is on
 * the card without starting Obsidian.
 */

export interface EmbedVerseVM {
  number: number;
  /** Verse text with no markup — highlights belong in the reader. */
  text: string;
}

export interface ScriptureEmbedVM {
  ref: ScriptureRef;
  /** The card's heading, e.g. "1. Mose 49:14, 15". */
  title: string;
  translation: string;
  jwLibrary: string;
  wol: string;
  verses: EmbedVerseVM[];
  /** Requested verses that do not exist in the chapter. */
  missing: number[];
}

export function buildEmbedViewModel(
  ref: ScriptureRef,
  chapterMarkdown: string,
  language: LanguageCode,
): ScriptureEmbedVM {
  const start = ref.startVerse ?? 1;
  const end = ref.endVerse ?? start;

  const chapter = parseChapter(chapterMarkdown);
  const found = extractVerseRange(chapter, start, end);

  const existing = new Set(found.map((v) => v.number));
  const missing: number[] = [];
  for (let n = start; n <= end; n++) if (!existing.has(n)) missing.push(n);

  // The span actually found decides the heading: if it was clipped at the end
  // of the chapter, the card should not promise more than it shows.
  const displayedRef: ScriptureRef =
    found.length > 0
      ? {
          ...ref,
          startVerse: found[0].number,
          endVerse: found[found.length - 1].number,
        }
      : ref;

  return {
    ref: displayedRef,
    title: formatRef(displayedRef),
    translation: translationLabel(language),
    jwLibrary: jwLibraryUrl(displayedRef, language),
    wol: wolUrl(displayedRef, language),
    verses: found.map((v) => ({ number: v.number, text: plain(v.text) })),
    missing,
  };
}
