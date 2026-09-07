import type { HighlightColor } from "./types";
import { HIGHLIGHT_COLORS } from "./types";
import { parseChapter } from "./chapterParser";
import { parse } from "./highlightCodec";

/**
 * Zählt Markierungen über Kapiteldateien hinweg.
 *
 * Nutzen heute: nachsehen, was tatsächlich im Vault steht — besonders die
 * von Hand gesetzten `==Text==` ohne Farbemoji.
 *
 * Nutzen später: Wenn Obsidian native Farbmarkierungen liefert, braucht die
 * Migration genau diesen Weg — alle Bibeldateien durchgehen, jeden Vers durch
 * den Codec schicken, zurückschreiben. Dann wird aus dem Zählen ein Umformen.
 */

export interface HighlightStats {
  /** Markierungen insgesamt. */
  total: number;
  byColor: Record<HighlightColor, number>;
  /** Markierungen ohne Farbemoji im Text. */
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

/** Zählt die Markierungen einer Kapiteldatei. */
export function scanChapter(markdown: string): HighlightStats {
  const stats = emptyStats();

  for (const vers of parseChapter(markdown).verses) {
    let imVers = 0;
    for (const segment of parse(vers.text)) {
      if (!segment.color) continue;
      imVers++;
      stats.total++;
      stats.byColor[segment.color]++;
      if (segment.implicitColor) stats.legacy++;
    }
    if (imVers > 0) stats.markedVerses++;
  }

  return stats;
}

/** Fasst mehrere Ergebnisse zusammen. */
export function mergeStats(teile: HighlightStats[]): HighlightStats {
  const gesamt = emptyStats();
  for (const teil of teile) {
    gesamt.total += teil.total;
    gesamt.legacy += teil.legacy;
    gesamt.markedVerses += teil.markedVerses;
    for (const farbe of HIGHLIGHT_COLORS) gesamt.byColor[farbe] += teil.byColor[farbe];
  }
  return gesamt;
}

/** Kurzbericht in einer Zeile je Farbe, für eine Notiz oder die Konsole. */
export function formatStats(stats: HighlightStats): string {
  if (stats.total === 0) return "Keine Markierungen gefunden.";

  const zeilen = HIGHLIGHT_COLORS.filter((f) => stats.byColor[f] > 0).map(
    (f) => `${f}: ${stats.byColor[f]}`,
  );
  const kopf = `${stats.total} Markierungen in ${stats.markedVerses} Versen`;
  const anhang = stats.legacy > 0 ? `\ndavon ${stats.legacy} ohne Farbemoji` : "";
  return `${kopf}\n${zeilen.join(" · ")}${anhang}`;
}
