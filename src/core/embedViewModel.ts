import type { ScriptureRef } from "./types";
import type { LanguageCode } from "./languageService";
import { formatRef } from "./referenceParser";
import { parseChapter, extractVerseRange } from "./chapterParser";
import { plain } from "./highlightCodec";
import { jwLibraryUrl, wolUrl, translationLabel } from "./languageService";

/**
 * Inhalt einer Scripture-Karte.
 *
 * Wie bei der Kapitelansicht entsteht hier nur das Modell; das Bauen der
 * Elemente übernimmt der Renderer. Dadurch lässt sich prüfen, *was* auf der
 * Karte steht, ohne Obsidian zu starten.
 */

export interface EmbedVerseVM {
  number: number;
  /** Verstext ohne jede Auszeichnung — Markierungen gehören in den Reader. */
  text: string;
}

export interface ScriptureEmbedVM {
  ref: ScriptureRef;
  /** Überschrift der Karte, z. B. "1. Mose 49:14, 15". */
  title: string;
  translation: string;
  jwLibrary: string;
  wol: string;
  verses: EmbedVerseVM[];
  /** Angeforderte Verse, die es im Kapitel nicht gibt. */
  missing: number[];
}

export function buildEmbedViewModel(
  ref: ScriptureRef,
  chapterMarkdown: string,
  language: LanguageCode,
): ScriptureEmbedVM {
  const start = ref.startVerse ?? 1;
  const end = ref.endVerse ?? start;

  const kapitel = parseChapter(chapterMarkdown);
  const found = extractVerseRange(kapitel, start, end);

  const existing = new Set(found.map((v) => v.number));
  const missing: number[] = [];
  for (let n = start; n <= end; n++) if (!existing.has(n)) missing.push(n);

  // Die tatsächlich gefundene Spanne bestimmt die Überschrift: wurde am
  // Kapitelende gekappt, soll die Karte nicht mehr versprechen, als sie zeigt.
  const angezeigteStelle: ScriptureRef =
    found.length > 0
      ? {
          ...ref,
          startVerse: found[0].number,
          endVerse: found[found.length - 1].number,
        }
      : ref;

  return {
    ref: angezeigteStelle,
    title: formatRef(angezeigteStelle),
    translation: translationLabel(language),
    jwLibrary: jwLibraryUrl(angezeigteStelle, language),
    wol: wolUrl(angezeigteStelle, language),
    verses: found.map((v) => ({ number: v.number, text: plain(v.text) })),
    missing,
  };
}
