import type { HighlightColor, HighlightSegment } from "./types";
import { parse, serialize, plain } from "./highlightCodec";

/**
 * Setzen, Umfärben und Entfernen from Highlights.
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
  const segments = parse(verseMarkdown);
  const ergebnis: SegmentSpan[] = [];
  let position = 0;
  let highlights = 0;

  segments.forEach((segment, index) => {
    const len = segment.text.length;
    ergebnis.push({
      segment,
      index,
      highlightIndex: segment.color ? highlights++ : -1,
      start: position,
      end: position + len,
    });
    position += len;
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

  let from = Math.max(0, Math.min(start, end));
  let to = Math.min(klartext.length, Math.max(start, end));

  while (from < to && /\s/.test(klartext[from])) from++;
  while (to > from && /\s/.test(klartext[to - 1])) to--;

  if (from >= to) return { ok: false, reason: "Die Auswahl ist leer." };

  const segmentSpans = spans(verseMarkdown);
  const beginn = segmentSpans.find((a) => from >= a.start && from < a.end);
  if (!beginn) return { ok: false, reason: "Die Auswahl liegt ausserhalb des Verses." };

  if (beginn.segment.color) {
    return { ok: false, reason: "Dieser Abschnitt ist bereits markiert." };
  }
  if (to > beginn.end) {
    return {
      ok: false,
      reason: "Die Auswahl reicht über eine bestehende Markierung hinaus.",
    };
  }

  const text = beginn.segment.text;
  const relativeFrom = from - beginn.start;
  const relativeTo = to - beginn.start;

  const updated: HighlightSegment[] = [];
  for (const span of segmentSpans) {
    if (span.index !== beginn.index) {
      updated.push(span.segment);
      continue;
    }
    if (relativeFrom > 0) updated.push({ text: text.slice(0, relativeFrom) });
    updated.push({ text: text.slice(relativeFrom, relativeTo), color });
    if (relativeTo < text.length) updated.push({ text: text.slice(relativeTo) });
  }

  return { ok: true, markdown: serialize(updated) };
}

/** Markiert den ganzen Vers. Bestehende Highlights werden dabei ersetzt. */
export function highlightWholeVerse(verseMarkdown: string, color: HighlightColor): OpResult {
  const text = plain(verseMarkdown).trim();
  if (!text) return { ok: false, reason: "Der Vers ist leer." };
  return { ok: true, markdown: serialize([{ text, color }]) };
}

/**
 * Ändert die Farbe der n-ten Markierung des Verses.
 *
 * War die Markierung bisher without Farbemoji notiert, bekommt sie jetzt eines —
 * der Nutzer has schliesslich ausdrücklich eine Farbe gewählt.
 */
export function recolorHighlight(
  verseMarkdown: string,
  highlightIndex: number,
  color: HighlightColor,
): OpResult {
  const segmentSpans = spans(verseMarkdown);
  const target = segmentSpans.find((a) => a.highlightIndex === highlightIndex);
  if (!target) return { ok: false, reason: "Diese Markierung gibt es nicht mehr." };

  const updated = segmentSpans.map((a) =>
    a.index === target.index ? { text: a.segment.text, color } : a.segment,
  );
  return { ok: true, markdown: serialize(updated) };
}

/**
 * Entfernt die n-te Markierung und stellt reinen Text wieder her.
 *
 * Der Wortlaut bleibt dabei zeichengenau erhalten; nur die Auszeichnung fällt
 * weg. Verknüpfte Notizen bleiben unberührt — sie hängen an der Bibelstelle,
 * nicht an der Markierung.
 */
export function removeHighlight(verseMarkdown: string, highlightIndex: number): OpResult {
  const segmentSpans = spans(verseMarkdown);
  const target = segmentSpans.find((a) => a.highlightIndex === highlightIndex);
  if (!target) return { ok: false, reason: "Diese Markierung gibt es nicht mehr." };

  const updated = segmentSpans.map((a) => (a.index === target.index ? { text: a.segment.text } : a.segment));
  return { ok: true, markdown: serialize(updated) };
}

/** Entfernt all Highlights eines Verses. */
export function removeAllHighlights(verseMarkdown: string): OpResult {
  return { ok: true, markdown: plain(verseMarkdown) };
}

/**
 * Wendet eine Änderung nur an, wenn der Vers noch der ist, auf den sie sich bezieht.
 *
 * Jede Operation hier top hängt an etwas, das *ausserhalb* des Verstextes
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
 *     without Prüfung: Dann sagte Jakob: ==🔴 Iss==achar ist ein Esel …
 *
 * Deshalb reist der erwartete Wortlaut mit und wird unmittelbar vor dem
 * Schreiben verglichen. Lieber nichts write und updated zeichnen als an der
 * falschen Stelle in eine Bibeldatei greifen.
 */
export function applyToVerse(
  expectedVerseText: string,
  currentVerseText: string,
  change: (verseMarkdown: string) => OpResult,
): OpResult {
  if (currentVerseText !== expectedVerseText) {
    return {
      ok: false,
      reason:
        "Der Vers hat sich geändert, seit die Ansicht ihn gezeichnet hat — " +
        "nichts geschrieben. Bitte noch einmal auswählen.",
    };
  }
  return change(currentVerseText);
}

/** Klartext einer bestimmten Markierung — Grundlage für Notiztitel. */
export function highlightText(verseMarkdown: string, highlightIndex: number): string | null {
  const target = spans(verseMarkdown).find((a) => a.highlightIndex === highlightIndex);
  return target ? target.segment.text : null;
}

/** Anzahl der Highlights im Vers. */
export function countHighlights(verseMarkdown: string): number {
  return spans(verseMarkdown).filter((a) => a.highlightIndex >= 0).length;
}

/**
 * Ersetzt einen Vers in der Kapiteldatei.
 *
 * Es wird ausschliesslich der Range zwischen den beiden Positionen getauscht.
 * Überschrift, Navigationszeile und all anderen Verse bleiben Zeichen für
 * Zeichen unangetastet — die Datei wird nicht updated built.
 */
export function replaceVerseText(
  chapterMarkdown: string,
  textStart: number,
  textEnd: number,
  newVerseText: string,
): string {
  if (textStart < 0 || textEnd > chapterMarkdown.length || textStart > textEnd) {
    throw new RangeError(
      `Ungültiger Bereich ${textStart}–${textEnd} für eine Datei mit ${chapterMarkdown.length} Zeichen.`,
    );
  }
  return chapterMarkdown.slice(0, textStart) + newVerseText + chapterMarkdown.slice(textEnd);
}
