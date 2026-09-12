import { parse } from "../../../src/core/highlightCodec";

/**
 * What running index a highlight inserted at `from` receives.
 *
 * `applyHighlight` returns the new verse text but not the index of the
 * highlight it created. Anyone wanting to remove it again has to know it — and
 * both vault tests simply assumed `0`.
 *
 * That held while the Bible folder was unhighlighted. It stops holding with
 * the first highlight of your own: if a highlight already lies before the new
 * one in the verse, `removeHighlight(..., 0)` removed the *old* one, the verse
 * came back different from how it was, and the test reported a bug in the
 * plugin where there was none.
 *
 * Counted in plain-text positions — the same arithmetic as in `highlightOps`:
 * highlights lie in reading order, so the new index equals the number of
 * highlights that end entirely before `from`.
 */
export function newHighlightIndex(verseText: string, from: number): number {
  let position = 0;
  let davor = 0;
  for (const segment of parse(verseText)) {
    const end = position + segment.text.length;
    if (segment.color && end <= from) davor++;
    position = end;
  }
  return davor;
}

/** Does the verse already carry a highlight? */
export function schonMarkiert(verseText: string): boolean {
  return parse(verseText).some((s) => s.color !== undefined);
}
