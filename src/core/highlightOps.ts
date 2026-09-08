import type { HighlightColor, HighlightSegment } from "./types";
import { parse, serialize, plain } from "./highlightCodec";

/**
 * Setzen, Umfärben und Entfernen von Markierungen.
 *
 * Alles hier arbeitet auf Zeichenketten: der Verstext geht hinein, der neue
 * Verstext kommt heraus. Kein DOM, keine Datei, kein Obsidian. Das ist
 * Absicht — dies ist die einzige Operation des Plugins, die in die
 * Bibeldateien schreibt, und sie muss vollständig prüfbar sein.
 *
 * Positionen werden im *Klartext* gezählt, also in dem, was der Leser sieht.
 * Die Auszeichnung im Markdown bleibt für den Aufrufer unsichtbar.
 */

export type OpResult =
  | { ok: true; markdown: string }
  | { ok: false; reason: string };

/** Klartextbereich, den ein Segment abdeckt. */
interface SegmentSpan {
  segment: HighlightSegment;
  index: number;
  /** Laufende Nummer unter den markierten Segmenten, sonst -1. */
  highlightIndex: number;
  start: number;
  end: number;
}

function spans(verseMarkdown: string): SegmentSpan[] {
  const segmente = parse(verseMarkdown);
  const ergebnis: SegmentSpan[] = [];
  let position = 0;
  let markierungen = 0;

  segmente.forEach((segment, index) => {
    const laenge = segment.text.length;
    ergebnis.push({
      segment,
      index,
      highlightIndex: segment.color ? markierungen++ : -1,
      start: position,
      end: position + laenge,
    });
    position += laenge;
  });

  return ergebnis;
}

/**
 * Markiert einen Ausschnitt des Verses.
 *
 * Führender und abschliessender Leerraum der Auswahl wird abgeschnitten —
 * wer mit der Maus auswählt, greift regelmässig ein Leerzeichen mit, und das
 * gehört nicht in die Markierung.
 *
 * Überschneidet die Auswahl eine bestehende Markierung, wird abgelehnt statt
 * geraten. Zwei ineinander verschachtelte `==` wären im Markdown nicht mehr
 * eindeutig lesbar.
 */
export function applyHighlight(
  verseMarkdown: string,
  start: number,
  end: number,
  color: HighlightColor,
): OpResult {
  const klartext = plain(verseMarkdown);

  let von = Math.max(0, Math.min(start, end));
  let bis = Math.min(klartext.length, Math.max(start, end));

  while (von < bis && /\s/.test(klartext[von])) von++;
  while (bis > von && /\s/.test(klartext[bis - 1])) bis--;

  if (von >= bis) return { ok: false, reason: "Die Auswahl ist leer." };

  const abschnitte = spans(verseMarkdown);
  const beginn = abschnitte.find((a) => von >= a.start && von < a.end);
  if (!beginn) return { ok: false, reason: "Die Auswahl liegt ausserhalb des Verses." };

  if (beginn.segment.color) {
    return { ok: false, reason: "Dieser Abschnitt ist bereits markiert." };
  }
  if (bis > beginn.end) {
    return {
      ok: false,
      reason: "Die Auswahl reicht über eine bestehende Markierung hinaus.",
    };
  }

  const text = beginn.segment.text;
  const relativVon = von - beginn.start;
  const relativBis = bis - beginn.start;

  const neu: HighlightSegment[] = [];
  for (const abschnitt of abschnitte) {
    if (abschnitt.index !== beginn.index) {
      neu.push(abschnitt.segment);
      continue;
    }
    if (relativVon > 0) neu.push({ text: text.slice(0, relativVon) });
    neu.push({ text: text.slice(relativVon, relativBis), color });
    if (relativBis < text.length) neu.push({ text: text.slice(relativBis) });
  }

  return { ok: true, markdown: serialize(neu) };
}

/** Markiert den ganzen Vers. Bestehende Markierungen werden dabei ersetzt. */
export function highlightWholeVerse(verseMarkdown: string, color: HighlightColor): OpResult {
  const text = plain(verseMarkdown).trim();
  if (!text) return { ok: false, reason: "Der Vers ist leer." };
  return { ok: true, markdown: serialize([{ text, color }]) };
}

/**
 * Ändert die Farbe der n-ten Markierung des Verses.
 *
 * War die Markierung bisher ohne Farbemoji notiert, bekommt sie jetzt eines —
 * der Nutzer hat schliesslich ausdrücklich eine Farbe gewählt.
 */
export function recolorHighlight(
  verseMarkdown: string,
  highlightIndex: number,
  color: HighlightColor,
): OpResult {
  const abschnitte = spans(verseMarkdown);
  const ziel = abschnitte.find((a) => a.highlightIndex === highlightIndex);
  if (!ziel) return { ok: false, reason: "Diese Markierung gibt es nicht mehr." };

  const neu = abschnitte.map((a) =>
    a.index === ziel.index ? { text: a.segment.text, color } : a.segment,
  );
  return { ok: true, markdown: serialize(neu) };
}

/**
 * Entfernt die n-te Markierung und stellt reinen Text wieder her.
 *
 * Der Wortlaut bleibt dabei zeichengenau erhalten; nur die Auszeichnung fällt
 * weg. Verknüpfte Notizen bleiben unberührt — sie hängen an der Bibelstelle,
 * nicht an der Markierung.
 */
export function removeHighlight(verseMarkdown: string, highlightIndex: number): OpResult {
  const abschnitte = spans(verseMarkdown);
  const ziel = abschnitte.find((a) => a.highlightIndex === highlightIndex);
  if (!ziel) return { ok: false, reason: "Diese Markierung gibt es nicht mehr." };

  const neu = abschnitte.map((a) => (a.index === ziel.index ? { text: a.segment.text } : a.segment));
  return { ok: true, markdown: serialize(neu) };
}

/** Entfernt alle Markierungen eines Verses. */
export function removeAllHighlights(verseMarkdown: string): OpResult {
  return { ok: true, markdown: plain(verseMarkdown) };
}

/**
 * Wendet eine Änderung nur an, wenn der Vers noch der ist, auf den sie sich bezieht.
 *
 * Jede Operation hier oben hängt an etwas, das *ausserhalb* des Verstextes
 * festgelegt wurde: `applyHighlight` an zwei Klartextpositionen aus der
 * gezeichneten Ansicht, `recolorHighlight` und `removeHighlight` an der
 * laufenden Nummer einer Markierung. Beides gilt nur für genau den Wortlaut,
 * der auf dem Schirm stand.
 *
 * Ein atomares Lesen-Ändern-Schreiben schützt davor nicht. Es sorgt dafür,
 * dass keine Änderung *verloren* geht — nicht dafür, dass die richtige
 * geschieht. Steht in der Datei inzwischen etwas anderes (Synchronisation,
 * ein zweites Editorfenster, eine zweite Bibel-Ansicht, zwei Klicks vor dem
 * Neuzeichnen), zeigen die Positionen auf fremden Text:
 *
 *     ausgewählt:  „Esel“ (Klartext 17–21)
 *     inzwischen:  „Dann sagte Jakob: Ịssachar ist ein Esel …“
 *     ohne Prüfung: Dann sagte Jakob: ==🔴 Iss==achar ist ein Esel …
 *
 * Deshalb reist der erwartete Wortlaut mit und wird unmittelbar vor dem
 * Schreiben verglichen. Lieber nichts schreiben und neu zeichnen als an der
 * falschen Stelle in eine Bibeldatei greifen.
 */
export function applyToVerse(
  erwarteterVerstext: string,
  aktuellerVerstext: string,
  aenderung: (verseMarkdown: string) => OpResult,
): OpResult {
  if (aktuellerVerstext !== erwarteterVerstext) {
    return {
      ok: false,
      reason:
        "Der Vers hat sich geändert, seit die Ansicht ihn gezeichnet hat — " +
        "nichts geschrieben. Bitte noch einmal auswählen.",
    };
  }
  return aenderung(aktuellerVerstext);
}

/** Klartext einer bestimmten Markierung — Grundlage für Notiztitel. */
export function highlightText(verseMarkdown: string, highlightIndex: number): string | null {
  const ziel = spans(verseMarkdown).find((a) => a.highlightIndex === highlightIndex);
  return ziel ? ziel.segment.text : null;
}

/** Anzahl der Markierungen im Vers. */
export function countHighlights(verseMarkdown: string): number {
  return spans(verseMarkdown).filter((a) => a.highlightIndex >= 0).length;
}

/**
 * Ersetzt einen Vers in der Kapiteldatei.
 *
 * Es wird ausschliesslich der Bereich zwischen den beiden Positionen getauscht.
 * Überschrift, Navigationszeile und alle anderen Verse bleiben Zeichen für
 * Zeichen unangetastet — die Datei wird nicht neu gebaut.
 */
export function replaceVerseText(
  chapterMarkdown: string,
  textStart: number,
  textEnd: number,
  neuerVerstext: string,
): string {
  if (textStart < 0 || textEnd > chapterMarkdown.length || textStart > textEnd) {
    throw new RangeError(
      `Ungültiger Bereich ${textStart}–${textEnd} für eine Datei mit ${chapterMarkdown.length} Zeichen.`,
    );
  }
  return chapterMarkdown.slice(0, textStart) + neuerVerstext + chapterMarkdown.slice(textEnd);
}
