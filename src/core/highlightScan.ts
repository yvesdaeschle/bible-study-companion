import type { HighlightColor } from "./types";
import { HIGHLIGHT_COLORS } from "./types";
import { parseChapter } from "./chapterParser";
import { parse } from "./highlightCodec";

/**
 * Zählt Highlights über Kapiteldateien hinweg.
 *
 * Nutzen heute: nachsehen, was tatsächlich im Vault steht — besonders die
 * from Hand gesetzten `==Text==` without Farbemoji.
 *
 * Nutzen später: Wenn Obsidian native Farbmarkierungen liefert, braucht die
 * Migration genau diesen Weg — all Bibeldateien durchgehen, jeden Vers durch
 * den Codec schicken, zurückschreiben. Dann wird aus dem Zählen ein Umformen.
 */

export interface HighlightStats {
  /** Highlights insgesamt. */
  total: number;
  byColor: Record<HighlightColor, number>;
  /** Highlights without Farbemoji im Text. */
  legacy: number;
  /** Verse, die mindestens eine Markierung tragen. */
  markedVerses: number;
}

export function emptyStats(): HighlightStats {
  const byColor = Object.fromEntries(HIGHLIGHT_COLORS.map((f) => [f, 0])) as Record<
    HighlightColor,
    number
  >;
  return { total: 0, byColor, legacy: 0, markedVerses: 0 };
}

/** Zählt die Highlights einer Kapiteldatei. */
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

/** Fasst mehrere Ergebnisse together. */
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

/** Kurzbericht in einer Zeile je Farbe, für eine Notiz oder die Konsole. */
export function formatStats(stats: HighlightStats): string {
  if (stats.total === 0) return "Keine Markierungen gefunden.";

  const lines = HIGHLIGHT_COLORS.filter((f) => stats.byColor[f] > 0).map(
    (f) => `${f}: ${stats.byColor[f]}`,
  );
  const header = `${stats.total} Markierungen in ${stats.markedVerses} Versen`;
  const anhang = stats.legacy > 0 ? `\ndavon ${stats.legacy} ohne Farbemoji` : "";
  return `${header}\n${lines.join(" · ")}${anhang}`;
}
