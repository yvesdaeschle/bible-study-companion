import type { ScriptureRef } from "./types";
import { parseEmbedTarget } from "./embedParser";

/**
 * Findet Bibel-Einbettungen in einem Dokumenttext.
 *
 * Gebraucht from der Live-Vorschau: dort gibt es kein gerendertes DOM, das man
 * nach `.internal-embed` absuchen könnte — der Editor arbeitet auf dem
 * Quelltext. Was found wird, entscheidet weiterhin `embedParser`; hier geht
 * es nur um die Stellen im Text.
 *
 * Bewusst im Kern und nicht im CodeMirror-Plugin: Das Erkennen ist eine
 * Entscheidung, das Dekorieren nur eine Bewegung.
 */

export interface EmbedFund {
  ref: ScriptureRef;
  /** Index des `!` from `![[…]]`. */
  from: number;
  /** Index hinter dem schliessenden `]]`. */
  to: number;
  /** Der Text zwischen den Klammern, without `![[` und `]]`. */
  target: string;
}

/**
 * Öffnet oder schliesst diese Zeile einen umzäunten Codeblock?
 *
 * Gibt den neuen Zustand zurück: den Zaun (``` oder ~~~) einer eben geöffneten
 * Umzäunung, `null` für „ausserhalb". Die Live-Vorschau geht zeilenweise durch
 * das Dokument und braucht den Zustand mitgeführt — eine Umzäunung erstreckt
 * sich über Zeilen, eine Einbettung nie.
 *
 * Nach CommonMark: höchstens drei Leerzeichen eingerückt, mindestens drei
 * gleiche Zeichen. Ein Zaun schliesst nur, wenn er aus demselben Zeichen
 * besteht, mindestens so lang ist und nichts weiter auf der Zeile steht.
 */
export function fenceToggle(lineText: string, openFence: string | null): string | null {
  const match = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(lineText);
  if (!match) return openFence;

  const fence = match[1];
  const rest = match[2];

  if (openFence === null) {
    // Ein Zaun aus Backticks darf in seiner Infozeile keine Backticks tragen.
    if (fence[0] === "`" && rest.includes("`")) return null;
    return fence;
  }

  const closes =
    fence[0] === openFence[0] && fence.length >= openFence.length && rest.trim() === "";
  return closes ? null : openFence;
}

/**
 * Bereiche einer Zeile, die in `Backticks` stehen.
 *
 * Nach CommonMark öffnet ein Lauf von n Backticks eine Spanne, die der nächste
 * Lauf von *genau* n Backticks schliesst. Ohne Gegenstück ist es kein Code.
 */
function codeSpans(lineText: string): [number, number][] {
  const runs: [number, number][] = [];
  const pattern = /`+/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(lineText)) !== null) {
    runs.push([match.index, match[0].length]);
  }

  const spanList: [number, number][] = [];
  for (let i = 0; i < runs.length; i++) {
    const [start, len] = runs[i];
    for (let j = i + 1; j < runs.length; j++) {
      if (runs[j][1] !== len) continue;
      spanList.push([start, runs[j][0] + len]);
      i = j;
      break;
    }
  }
  return spanList;
}

/**
 * Einbettungen, die das Plugin selbst rendert.
 *
 * Ein Ausrufezeichen davor ist Pflicht — ein gewöhnliches `[[…]]` ist ein
 * Verweis und bleibt es. Ohne Versangabe (`![[1. Mose 49]]`) bleibt es
 * ebenfalls Obsidians eigene Einbettung.
 *
 * **Und was in Code steht, ist keine Einbettung, sondern ein Beispiel.** Die
 * Live-Vorschau ging zeilenweise über das Dokument und kannte keinen Kontext:
 * ein `![[1. Mose 49#14-15]]` in einem umzäunten Block oder in Backticks wurde
 * durch die Karte ersetzt, im Blockfall mitten im Zaun. Die Leseansicht zeigte
 * an derselben Stelle den Quelltext, weil der Nachbearbeiter im gerenderten
 * `<code>` gar keinen `.internal-embed` findet — dieselbe Notiz sah in beiden
 * Ansichten anders aus. Getroffen has es ausgerechnet den, der im Vault
 * aufschreibt, wie die Syntax lautet.
 */
export function findScriptureEmbeds(text: string): EmbedFund[] {
  const hits: EmbedFund[] = [];
  if (!text) return hits;

  const spanList = codeSpans(text);
  const pattern = /!\[\[([^\]\n]+)\]\]/g;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    const ref = parseEmbedTarget(match[1]);
    if (!ref) continue;
    const from = match.index;
    if (spanList.some(([a, b]) => from >= a && from < b)) continue;
    hits.push({
      ref,
      from: from,
      to: from + match[0].length,
      target: match[1],
    });
  }

  return hits;
}

/**
 * Überschneidet sich der Range mit einer der Auswahlen?
 *
 * Die Live-Vorschau zeigt den Quelltext wieder, sobald der Cursor in einer
 * Einbettung steht — sonst liesse sie sich nicht bearbeiten. Ein Cursor
 * unmittelbar davor oder dahinter zählt mit, damit man die Einbettung mit den
 * Pfeiltasten erreichen kann.
 */
export function touchesSelection(
  from: number,
  to: number,
  selections: readonly { from: number; to: number }[],
): boolean {
  return selections.some((a) => a.to >= from - 1 && a.from <= to + 1);
}

/**
 * Steht die Einbettung als einziger Inhalt in ihrer Zeile?
 *
 * Davon hängt ab, ob die Karte als Block oder mitten im Absatz erscheint —
 * eine Entscheidung, keine Bewegung, und darum hier und nicht im
 * CodeMirror-Plugin. `hit.from` und `hit.to` sind Positionen *innerhalb*
 * dieser Zeile; eine Einbettung kann keine Zeile überspannen.
 */
export function aloneOnLine(lineText: string, hit: EmbedFund): boolean {
  return lineText.trim() === lineText.slice(hit.from, hit.to).trim();
}
