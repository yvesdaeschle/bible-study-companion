import type { HighlightColor } from "./types";
import { HIGHLIGHT_COLORS } from "./types";
import { parseChapter } from "./chapterParser";
import { parse } from "./highlightCodec";

/**
 * Counts highlights across chapter files.
 *
 * Use today: seeing what is actually in the vault — especially the hand-made
 * `==Text==` without a colour emoji.
 *
 * Use later: when Obsidian ships native colour highlights, the migration needs
 * exactly this path — walk every Bible file, send each verse through the
 * codec, write it back. Counting then becomes converting.
 */

export interface HighlightStats {
  /** Highlights in total. */
  total: number;
  byColor: Record<HighlightColor, number>;
  /** Highlights with no colour emoji in the text. */
  legacy: number;
  /** Verses carrying at least one highlight. */
  markedVerses: number;
}

export function emptyStats(): HighlightStats {
  const byColor = Object.fromEntries(HIGHLIGHT_COLORS.map((f) => [f, 0])) as Record<
    HighlightColor,
    number
  >;
  return { total: 0, byColor, legacy: 0, markedVerses: 0 };
}

/** Counts the highlights in one chapter file. */
export function scanChapter(markdown: string): HighlightStats {
  const stats = emptyStats();

  for (const verse of parseChapter(markdown).verses) {
    let inVerse = 0;
    for (const segment of parse(verse.text)) {
      if (!segment.color) continue;
      inVerse++;
      stats.total++;
      stats.byColor[segment.color]++;
      if (segment.implicitColor) stats.legacy++;
    }
    if (inVerse > 0) stats.markedVerses++;
  }

  return stats;
}

/** Combines several results. */
export function mergeStats(parts: HighlightStats[]): HighlightStats {
  const total = emptyStats();
  for (const teil of parts) {
    total.total += teil.total;
    total.legacy += teil.legacy;
    total.markedVerses += teil.markedVerses;
    for (const color of HIGHLIGHT_COLORS) total.byColor[color] += teil.byColor[color];
  }
  return total;
}

/** Short report, one line per colour, for a note or the console. */
export function formatStats(stats: HighlightStats): string {
  if (stats.total === 0) return "Keine Markierungen gefunden.";

  const lines = HIGHLIGHT_COLORS.filter((f) => stats.byColor[f] > 0).map(
    (f) => `${f}: ${stats.byColor[f]}`,
  );
  const header = `${stats.total} Markierungen in ${stats.markedVerses} Versen`;
  const anhang = stats.legacy > 0 ? `\ndavon ${stats.legacy} ohne Farbemoji` : "";
  return `${header}\n${lines.join(" · ")}${anhang}`;
}
