import type { HighlightColor, HighlightSegment } from "./types";
import { parse, serialize, plain } from "./highlightCodec";

/**
 * Applying, recolouring and removing highlights.
 *
 * Everything here works on strings: the verse text goes in, the new verse text
 * comes out. No DOM, no file, no Obsidian. That is deliberate — this is the
 * one operation in the plugin that writes into Bible files, and it has to be
 * verifiable end to end.
 *
 * Positions are counted in the *plain text*, i.e. in what the reader sees. The
 * markup in the Markdown stays invisible to the caller.
 */

export type OpResult =
  | { ok: true; markdown: string }
  | { ok: false; reason: string };

/** The plain-text range a segment covers. */
interface SegmentSpan {
  segment: HighlightSegment;
  index: number;
  /** Running index among the highlighted segments, otherwise -1. */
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
 * Highlights a stretch of the verse.
 *
 * Leading and trailing whitespace of the selection is trimmed — selecting with
 * the mouse regularly picks up a space, and that does not belong inside the
 * highlight.
 *
 * If the selection overlaps an existing highlight it is refused rather than
 * guessed at. Two nested `==` would no longer be unambiguously readable in the
 * Markdown.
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

/** Highlights the whole verse, replacing any existing highlights. */
export function highlightWholeVerse(verseMarkdown: string, color: HighlightColor): OpResult {
  const text = plain(verseMarkdown).trim();
  if (!text) return { ok: false, reason: "Der Vers ist leer." };
  return { ok: true, markdown: serialize([{ text, color }]) };
}

/**
 * Changes the colour of the verse's nth highlight.
 *
 * If the highlight was written without a colour emoji so far, it gets one now —
 * the user did after all pick a colour explicitly.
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
 * Removes the nth highlight and restores plain text.
 *
 * The wording is preserved character for character; only the markup goes.
 * Linked notes are untouched — they hang off the scripture reference, not off
 * the highlight.
 */
export function removeHighlight(verseMarkdown: string, highlightIndex: number): OpResult {
  const segmentSpans = spans(verseMarkdown);
  const target = segmentSpans.find((a) => a.highlightIndex === highlightIndex);
  if (!target) return { ok: false, reason: "Diese Markierung gibt es nicht mehr." };

  const updated = segmentSpans.map((a) => (a.index === target.index ? { text: a.segment.text } : a.segment));
  return { ok: true, markdown: serialize(updated) };
}

/** Removes every highlight from a verse. */
export function removeAllHighlights(verseMarkdown: string): OpResult {
  return { ok: true, markdown: plain(verseMarkdown) };
}

/**
 * Applies a change only if the verse is still the one it refers to.
 *
 * Every operation above hangs off something settled *outside* the verse text:
 * `applyHighlight` off two plain-text positions from the drawn view,
 * `recolorHighlight` and `removeHighlight` off a highlight's running index.
 * Both only hold for exactly the wording that was on screen.
 *
 * An atomic read-modify-write does not protect against this. It ensures no
 * change is *lost* — not that the right one happens. If the file meanwhile
 * holds something else (sync, a second editor window, a second Bible view, two
 * clicks before the redraw), the positions point at someone else's text:
 *
 *     selected:   „Esel“ (plain text 17–21)
 *     meanwhile:  „Dann sagte Jakob: Ịssachar ist ein Esel …“
 *     unchecked:  Dann sagte Jakob: ==🔴 Iss==achar ist ein Esel …
 *
 * So the expected wording travels along and is compared immediately before
 * writing. Better to write nothing and redraw than to reach into a Bible file
 * at the wrong place.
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

/** Plain text of one particular highlight — the basis for note titles. */
export function highlightText(verseMarkdown: string, highlightIndex: number): string | null {
  const target = spans(verseMarkdown).find((a) => a.highlightIndex === highlightIndex);
  return target ? target.segment.text : null;
}

/** Number of highlights in the verse. */
export function countHighlights(verseMarkdown: string): number {
  return spans(verseMarkdown).filter((a) => a.highlightIndex >= 0).length;
}

/**
 * Replaces one verse inside the chapter file.
 *
 * Only the range between the two positions is swapped. The heading, the
 * navigation line and every other verse stay untouched character for
 * character — the file is not rebuilt.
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
