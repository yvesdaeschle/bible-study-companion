import type { ScriptureRef } from "./types";
import { parseEmbedTarget } from "./embedParser";

/**
 * Findet Bibel-Einbettungen in einem Dokumenttext.
 *
 * Gebraucht von der Live-Vorschau: dort gibt es kein gerendertes DOM, das man
 * nach `.internal-embed` absuchen könnte — der Editor arbeitet auf dem
 * Quelltext. Was gefunden wird, entscheidet weiterhin `embedParser`; hier geht
 * es nur um die Stellen im Text.
 *
 * Bewusst im Kern und nicht im CodeMirror-Plugin: Das Erkennen ist eine
 * Entscheidung, das Dekorieren nur eine Bewegung.
 */

export interface EmbedFund {
  ref: ScriptureRef;
  /** Index des `!` von `![[…]]`. */
  from: number;
  /** Index hinter dem schliessenden `]]`. */
  to: number;
  /** Der Text zwischen den Klammern, ohne `![[` und `]]`. */
  target: string;
}

/**
 * Einbettungen, die das Plugin selbst rendert.
 *
 * Ein Ausrufezeichen davor ist Pflicht — ein gewöhnliches `[[…]]` ist ein
 * Verweis und bleibt es. Ohne Versangabe (`![[1. Mose 49]]`) bleibt es
 * ebenfalls Obsidians eigene Einbettung.
 */
export function findScriptureEmbeds(text: string): EmbedFund[] {
  const funde: EmbedFund[] = [];
  if (!text) return funde;

  const muster = /!\[\[([^\]\n]+)\]\]/g;
  let treffer: RegExpExecArray | null;

  while ((treffer = muster.exec(text)) !== null) {
    const ref = parseEmbedTarget(treffer[1]);
    if (!ref) continue;
    funde.push({
      ref,
      from: treffer.index,
      to: treffer.index + treffer[0].length,
      target: treffer[1],
    });
  }

  return funde;
}

/**
 * Überschneidet sich der Bereich mit einer der Auswahlen?
 *
 * Die Live-Vorschau zeigt den Quelltext wieder, sobald der Cursor in einer
 * Einbettung steht — sonst liesse sie sich nicht bearbeiten. Ein Cursor
 * unmittelbar davor oder dahinter zählt mit, damit man die Einbettung mit den
 * Pfeiltasten erreichen kann.
 */
export function beruehrtAuswahl(
  from: number,
  to: number,
  auswahlen: readonly { from: number; to: number }[],
): boolean {
  return auswahlen.some((a) => a.to >= from - 1 && a.from <= to + 1);
}

/**
 * Steht die Einbettung als einziger Inhalt in ihrer Zeile?
 *
 * Davon hängt ab, ob die Karte als Block oder mitten im Absatz erscheint —
 * eine Entscheidung, keine Bewegung, und darum hier und nicht im
 * CodeMirror-Plugin. `fund.from` und `fund.to` sind Positionen *innerhalb*
 * dieser Zeile; eine Einbettung kann keine Zeile überspannen.
 */
export function alleinInDerZeile(zeilentext: string, fund: EmbedFund): boolean {
  return zeilentext.trim() === zeilentext.slice(fund.from, fund.to).trim();
}
