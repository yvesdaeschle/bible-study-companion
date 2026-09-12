import { parse } from "../../../src/core/highlightCodec";

/**
 * Welche laufende Nummer eine bei `from` eingefügte Markierung bekommt.
 *
 * `applyHighlight` liefert den neuen Verstext, aber nicht die Nummer der
 * Markierung, die es created hat. Wer sie wieder entfernen will, muss sie
 * kennen — und beide Vault-Tests nahmen dafür einfach `0` an.
 *
 * Das stimmte, solange der Bibelordner unmarkiert war. Genau das hört mit dem
 * ersten eigenen Markieren auf: liegt im Vers schon eine Markierung vor der
 * neuen, entfernte `removeHighlight(..., 0)` die *alte*, der Vers kam anders
 * zurück als er war, und der Test meldete einen Fehler im Plugin, wo keiner
 * war.
 *
 * Gezählt wird in Klartextpositionen — dieselbe Rechnung wie in
 * `highlightOps`: Markierungen liegen in Lesereihenfolge, also ist die neue
 * Nummer gleich der Zahl der Markierungen, die vollständig vor `from` enden.
 */
export function neueMarkierungsNummer(verseText: string, from: number): number {
  let position = 0;
  let davor = 0;
  for (const segment of parse(verseText)) {
    const end = position + segment.text.length;
    if (segment.color && end <= from) davor++;
    position = end;
  }
  return davor;
}

/** Trägt der Vers bereits eine Markierung? */
export function schonMarkiert(verseText: string): boolean {
  return parse(verseText).some((s) => s.color !== undefined);
}
