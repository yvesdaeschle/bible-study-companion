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
  /** Der Text zwischen den Klammern, ohne `![[` und `]]`. */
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
export function zaunWechsel(lineText: string, offen: string | null): string | null {
  const treffer = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(lineText);
  if (!treffer) return offen;

  const zaun = treffer[1];
  const rest = treffer[2];

  if (offen === null) {
    // Ein Zaun aus Backticks darf in seiner Infozeile keine Backticks tragen.
    if (zaun[0] === "`" && rest.includes("`")) return null;
    return zaun;
  }

  const schliesst =
    zaun[0] === offen[0] && zaun.length >= offen.length && rest.trim() === "";
  return schliesst ? null : offen;
}

/**
 * Bereiche einer Zeile, die in `Backticks` stehen.
 *
 * Nach CommonMark öffnet ein Lauf von n Backticks eine Spanne, die der nächste
 * Lauf von *genau* n Backticks schliesst. Ohne Gegenstück ist es kein Code.
 */
function codeSpannen(lineText: string): [number, number][] {
  const laeufe: [number, number][] = [];
  const muster = /`+/g;
  let treffer: RegExpExecArray | null;
  while ((treffer = muster.exec(lineText)) !== null) {
    laeufe.push([treffer.index, treffer[0].length]);
  }

  const spannen: [number, number][] = [];
  for (let i = 0; i < laeufe.length; i++) {
    const [start, len] = laeufe[i];
    for (let j = i + 1; j < laeufe.length; j++) {
      if (laeufe[j][1] !== len) continue;
      spannen.push([start, laeufe[j][0] + len]);
      i = j;
      break;
    }
  }
  return spannen;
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
 * Ansichten anders aus. Getroffen hat es ausgerechnet den, der im Vault
 * aufschreibt, wie die Syntax lautet.
 */
export function findScriptureEmbeds(text: string): EmbedFund[] {
  const hits: EmbedFund[] = [];
  if (!text) return hits;

  const spannen = codeSpannen(text);
  const muster = /!\[\[([^\]\n]+)\]\]/g;
  let treffer: RegExpExecArray | null;

  while ((treffer = muster.exec(text)) !== null) {
    const ref = parseEmbedTarget(treffer[1]);
    if (!ref) continue;
    const from = treffer.index;
    if (spannen.some(([a, b]) => from >= a && from < b)) continue;
    hits.push({
      ref,
      from: from,
      to: from + treffer[0].length,
      target: treffer[1],
    });
  }

  return hits;
}

/**
 * Überschneidet sich der Bereich mit einer der Auswahlen?
 *
 * Die Live-Vorschau zeigt den Quelltext wieder, sobald der Cursor in einer
 * Einbettung steht — sonst liesse sie sich nicht bearbeiten. Ein Cursor
 * unmittelbar davor oder dahinter zählt mit, damit man die Einbettung mit den
 * Pfeiltasten erreichen kann.
 */
export function touchesSelection(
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
 * CodeMirror-Plugin. `hit.from` und `hit.to` sind Positionen *innerhalb*
 * dieser Zeile; eine Einbettung kann keine Zeile überspannen.
 */
export function alleinInDerZeile(lineText: string, hit: EmbedFund): boolean {
  return lineText.trim() === lineText.slice(hit.from, hit.to).trim();
}
