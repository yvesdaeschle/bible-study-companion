/**
 * The text a selection hands on — to a note, a quote with its source.
 *
 * A selection over two lines of a verse contains the line break the layout put
 * between them. That break belongs to the layout, not to the words: a quote or a
 * note wants them on one line, separated by a single space.
 */
export function selectionText(raw: string): string {
  return raw.replace(/\u2060/g, "").replace(/\s*[\r\n]\s*/g, " ").trim();
}

/** A stretch of selected verse text and the verse it belongs to. */
export interface VerseRun {
  verse: number;
  text: string;
}

/**
 * The words of a selection over several verses, without their numbers.
 *
 * The verse numbers are buttons and the space between two verses comes from
 * CSS, so neither is in the text runs: a space is put where one verse ends and
 * the next begins, and nothing else is added.
 */
export function joinVerseRuns(runs: VerseRun[]): string {
  let out = "";
  let last: number | null = null;
  for (const run of runs) {
    if (last !== null && run.verse !== last && out && !/\s$/.test(out) && !/^\s/.test(run.text)) out += " ";
    out += run.text;
    last = run.verse;
  }
  return selectionText(out);
}
