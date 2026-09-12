/**
 * Cuts out the paragraph around a hit.
 *
 * The card in the study pane should show *what the passage is about* — not the
 * top of the file and not the YAML properties. So the search runs forwards and
 * backwards from the hit to the next blank line.
 */

export interface Snippet {
  /** The paragraph, truncated if needed. */
  text: string;
  /** Position of the scripture reference within `text`. */
  matchStart: number;
  matchEnd: number;
  /** Was anything cut off at the start or the end? */
  truncatedBefore: boolean;
  truncatedAfter: boolean;
}

export const DEFAULT_SNIPPET_LENGTH = 260;

/*
 * Paragraph boundaries, in both line-ending conventions — in a single pass.
 *
 * Searching for `\n\n` alone never matches in a CRLF file: there two
 * paragraphs are separated by `\r\n\r\n`. So both forms have to be found.
 *
 * What stood here searched for *both* strings and took the nearer one. The
 * catch: in a file with LF line endings — i.e. every ordinary one —
 * `\r\n\r\n` occurs nowhere, so `lastIndexOf`/`indexOf` scan the entire
 * file, once backwards and once forwards. Per hit. The cost was quadratic in
 * the file size, at exactly the spot where `findMentions` had already shed it
 * one layer down:
 *
 *     4 MB, 27 027 hits — with the two searches  31 833 ms
 *                         without them                  2 ms
 *
 * Once at startup and again after every save of the same file, and
 * `indexFileInto` does not yield within a file.
 *
 * Instead the walk goes character by character from the hit and stops at the
 * first paragraph break. That costs a paragraph, not a file — and recognises
 * both conventions on the way, without having to know in advance which one is
 * present.
 */

const LF = 10;
const CR = 13;

/**
 * Start of the paragraph `offset` falls in.
 *
 * Looks for the last line ending at or before `offset` that is preceded by an
 * empty line: `\n\n` (LF) or `\r\n\r\n` (CRLF).
 */
function absatzAnfang(text: string, offset: number): number {
  for (let i = Math.min(offset, text.length - 1); i > 0; i--) {
    if (text.charCodeAt(i) !== LF) continue;
    let j = i - 1;
    if (j >= 0 && text.charCodeAt(j) === CR) j--;
    if (j >= 0 && text.charCodeAt(j) === LF) return i + 1;
  }
  return 0;
}

/** End of the paragraph `offset` falls in — otherwise the end of the file. */
function absatzEnde(text: string, offset: number): number {
  for (let i = Math.max(0, offset); i < text.length; i++) {
    const char = text.charCodeAt(i);
    if (char === LF && text.charCodeAt(i + 1) === LF) return i;
    if (
      char === CR &&
      text.charCodeAt(i + 1) === LF &&
      text.charCodeAt(i + 2) === CR &&
      text.charCodeAt(i + 3) === LF
    ) {
      return i;
    }
  }
  return text.length;
}

/** Length of the YAML frontmatter at the top of the file, otherwise 0. */
export function frontmatterLength(text: string): number {
  if (!text.startsWith("---")) return 0;
  const end = text.indexOf("\n---", 3);
  if (end < 0) return 0;
  const nachTrenner = text.indexOf("\n", end + 1);
  return nachTrenner < 0 ? text.length : nachTrenner + 1;
}

/**
 * Fetches the paragraph around `offset`.
 *
 * If the paragraph is longer than `maxLength` it is trimmed around the hit —
 * so the scripture reference always stays visible.
 */
export function extractSnippet(
  text: string,
  offset: number,
  matchLength: number,
  maxLength = DEFAULT_SNIPPET_LENGTH,
): Snippet {
  const contentStart = frontmatterLength(text);
  const sicherOffset = Math.max(contentStart, Math.min(offset, text.length));

  /*
   * If the hit sits inside the frontmatter, the offset is pushed forward — the
   * snippet then shows the first paragraph of the body, which does not contain
   * the reference at all. The positions would be a lie and the study pane
   * would highlight the first few characters of something else entirely.
   * Better to show the paragraph and highlight nothing.
   */
  const inDerFrontmatter = offset < contentStart;

  // Paragraph boundaries: a blank line before and after.
  let paragraphOf = absatzAnfang(text, sicherOffset);
  if (paragraphOf < contentStart) paragraphOf = contentStart;

  const absatzBis = absatzEnde(text, sicherOffset);

  let from = paragraphOf;
  let to = absatzBis;
  let truncatedAtStart = false;
  let truncatedAtEnd = false;

  if (to - from > maxLength) {
    // Trim around the hit rather than bluntly chopping off the front.
    const spielraum = Math.max(0, Math.floor((maxLength - matchLength) / 2));
    const newStart = Math.max(from, sicherOffset - spielraum);
    const newEnd = Math.min(to, newStart + maxLength);

    if (newStart > from) {
      // Cut at a word boundary, not in the middle of a word.
      const gap = text.indexOf(" ", newStart);
      from = gap >= 0 && gap < sicherOffset ? gap + 1 : newStart;
      truncatedAtStart = true;
    }
    if (newEnd < to) {
      const gap = text.lastIndexOf(" ", newEnd);
      to = gap > sicherOffset + matchLength ? gap : newEnd;
      truncatedAtEnd = true;
    }
  }

  const raw = text.slice(from, to);
  const vorneAbgeschnitten = raw.length - raw.replace(/^\s+/, "").length;
  const excerpt = raw.trim();

  const matchStart = sicherOffset - from - vorneAbgeschnitten;

  if (inDerFrontmatter) {
    return {
      text: excerpt,
      matchStart: 0,
      matchEnd: 0,
      truncatedBefore: truncatedAtStart,
      truncatedAfter: truncatedAtEnd,
    };
  }

  return {
    text: excerpt,
    matchStart: Math.max(0, Math.min(matchStart, excerpt.length)),
    matchEnd: Math.max(0, Math.min(matchStart + matchLength, excerpt.length)),
    truncatedBefore: truncatedAtStart,
    truncatedAfter: truncatedAtEnd,
  };
}

/**
 * Wraps the hit inside the snippet in a highlight element.
 *
 * The snippet is rendered as Markdown in the study pane — before, it sat there
 * as raw text, and `![[1. Mose 1#1-3]]`, `**fett**` and bullet dashes were
 * readable literally. Highlighting the hit was the reason: it hung off
 * character positions in the source, and those do not survive rendering.
 *
 * So the marker goes into the source *before* rendering. That only works for
 * hits in running text (`1Mo 49:14`) — nothing there can be read as Markdown.
 * A wiki link must not be wrapped this way or Obsidian stops resolving it;
 * that one is recognised after rendering on the finished element (see
 * `linkTarget` in mentionScanner).
 *
 * With no usable range the text comes back unchanged.
 */
export function markHit(
  snippet: string,
  matchStart: number,
  matchEnd: number,
  klass = "bsc-mention",
): string {
  if (matchEnd <= matchStart || matchStart < 0 || matchEnd > snippet.length) return snippet;
  return (
    snippet.slice(0, matchStart) +
    `<span class="${klass}">` +
    snippet.slice(matchStart, matchEnd) +
    "</span>" +
    snippet.slice(matchEnd)
  );
}

/**
 * Strips frontmatter and the quoted verse out of a verse note.
 *
 * What matters in the study pane is your own thought, not the metadata and not
 * the verse, which is sitting right next to it anyway.
 */
export function noteBodyPreview(markdown: string, maxLength = 400): string {
  let text = markdown.slice(frontmatterLength(markdown));

  // Drop leading quote blocks — that is the inserted verse text.
  const lines = text.split("\n");
  let i = 0;
  while (i < lines.length && (lines[i].trim() === "" || lines[i].trimStart().startsWith(">"))) {
    i++;
  }
  text = lines.slice(i).join("\n").trim();

  if (text.length <= maxLength) return text;
  const section = text.slice(0, maxLength);
  const anWortgrenze = section.replace(/\s+\S*$/, "");
  return `${(anWortgrenze.length > maxLength * 0.5 ? anWortgrenze : section).trim()}…`;
}
