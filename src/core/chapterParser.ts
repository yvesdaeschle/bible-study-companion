/**
 * Splits a chapter file from the vault into individual verses.
 *
 * Layout of the files in _System/Bibel/:
 *
 *     # 1. Mose 49
 *
 *     [[1. Mose 48|← 1. Mose 48]] | [[1. Mose]] | [[1. Mose 50|1. Mose 50 →]]
 *     ***
 *
 *     ###### 14
 *     Ein Beispielvers steht in dieser Zeile, …
 *
 *     ###### 15
 *     Und ein weiterer Beispielvers folgt hier, …
 *
 * The heading, the navigation line and the separator all sit before the first
 * "###### N" and therefore drop out by themselves.
 */

interface ParsedVerse {
  number: number;
  /** Verse text without surrounding blank lines, exactly as it sits in the file. */
  text: string;
  /**
   * Stanza headings — a Hebrew letter in the acrostics (Psalm 119, Proverbs 31,
   * Lamentations …) — with their place in `text`: 0 before the verse, more where
   * one stands inside it (Psalms 111 and 112). Absent where there are none.
   */
  stanzas?: Stanza[];
}

export interface Stanza {
  /** Offset in the verse text the heading stands before. */
  at: number;
  /** The heading as written, e.g. „ב (Bet)“. */
  text: string;
}

/**
 * A Psalm's superscription — the line above verse 1.
 *
 * 124 chapters carry one: 120 Psalms and 4 in Klagelieder. In the file it sits
 * under a heading `###### -` instead of a number, and in the JW Library it
 * stands in italics above verse 1.
 *
 * Deliberately *not* a verse, and kept apart from them here. Everything the
 * plugin does to verses — notes, the badge, media —
 * hangs off a verse number, and none of it belongs on a superscription.
 */
interface ParsedSuperscription {
  /** Text exactly as it sits in the file, including its italic asterisks. */
  text: string;
}

interface ParsedChapter {
  verses: ParsedVerse[];
  byNumber: Map<number, ParsedVerse>;
  /** The superscription, where the chapter has one. */
  superscription: ParsedSuperscription | null;
}

/**
 * Block heading: six hashes, a space, then a verse number or a lone `-`.
 *
 * The `-` is collected along with the numbers rather than searched for
 * separately, because the block boundaries depend on it: a block runs to the
 * *next* heading, and a heading left out of the list would be swallowed by the
 * block before it.
 */
const BLOCK_HEADING = /^######[ \t]+(\d+|-)[ \t]*\r?$/gm;

/**
 * A stanza heading: exactly five hashes, before the verse it heads or on a
 * line of its own inside a verse's block.
 * It used to run on at the end of the verse before — „… im Stich. ב (Bet)“ —
 * and travelled into quotes, note titles and embeds.
 */
const STANZA_LINE = /^#####[ \t]+(.+?)[ \t]*\r?$/;

/**
 * Takes the stanza headings out of a block's text.
 *
 * Headings after the last line of text belong to the next verse; the rest stand
 * where they are, and the text reads on across them with one space. A block
 * without a heading is returned as it was.
 */
function splitStanzas(raw: string): { text: string; inside: Stanza[]; after: string[] } {
  if (!/^#####[ \t]/m.test(raw)) return { text: raw.trim(), inside: [], after: [] };
  let text = "";
  const inside: Stanza[] = [];
  let pending: string[] = [];
  for (const line of raw.split("\n")) {
    const heading = STANZA_LINE.exec(line);
    if (heading) {
      pending.push(heading[1]);
      continue;
    }
    const words = line.trim();
    if (!words) continue;
    if (text) text += " ";
    for (const name of pending) inside.push({ at: text.length, text: name });
    pending = [];
    text += words;
  }
  return { text, inside, after: pending };
}

/** The label of a superscription's heading. */
const SUPERSCRIPTION_LABEL = "-";

export function parseChapter(markdown: string): ParsedChapter {
  const verses: ParsedVerse[] = [];
  const byNumber = new Map<number, ParsedVerse>();
  let superscription: ParsedSuperscription | null = null;
  if (!markdown) return { verses, byNumber, superscription };

  // Collect every heading first, then assign the gaps between them.
  const headings: { label: string; blockStart: number }[] = [];
  BLOCK_HEADING.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = BLOCK_HEADING.exec(markdown)) !== null) {
    headings.push({
      label: match[1],
      blockStart: match.index + match[0].length,
    });
  }

  // Headings waiting for the verse they stand before. The first can sit in the
  // chapter's head, before any block (Klagelieder 1).
  const firstBlock = headings.length > 0 ? markdown.lastIndexOf("\n######", headings[0].blockStart) : -1;
  let waiting = splitStanzas(firstBlock < 0 ? "" : markdown.slice(0, firstBlock)).after;

  for (let i = 0; i < headings.length; i++) {
    const header = headings[i];
    const following = headings[i + 1];
    // The block runs to the next heading, or to the end of the file. The next
    // heading's `blockStart` points past its own text, so the search goes
    // backwards from there.
    const blockEnd =
      following === undefined
        ? markdown.length
        : markdown.lastIndexOf("\n######", following.blockStart);

    const raw = markdown.slice(header.blockStart, blockEnd < 0 ? markdown.length : blockEnd);

    // Leading and trailing blank lines are not part of the text.
    const { text, inside, after } = splitStanzas(raw);
    const before = waiting;
    waiting = after;

    if (header.label === SUPERSCRIPTION_LABEL) {
      // Only the first one counts, the same rule as for a repeated verse number.
      if (superscription === null && text) {
        superscription = { text };
      }
      waiting = [...before, ...after];
      continue;
    }

    const num = Number(header.label);
    if (!Number.isInteger(num) || num < 1) continue;
    const verse: ParsedVerse = { number: num, text };
    const stanzas = [...before.map((name) => ({ at: 0, text: name })), ...inside];
    if (stanzas.length > 0) verse.stanzas = stanzas;

    // If a verse number appears twice, the first one wins.
    if (!byNumber.has(verse.number)) {
      verses.push(verse);
      byNumber.set(verse.number, verse);
    }
  }

  return { verses, byNumber, superscription };
}

/**
 * Fetches a verse range as one contiguous list.
 *
 * Missing verses are skipped rather than treated as failure — a chapter file
 * with a gap should not blow up the whole embed.
 */
export function extractVerseRange(
  chapter: ParsedChapter,
  startVerse: number,
  endVerse: number,
): ParsedVerse[] {
  const from = Math.min(startVerse, endVerse);
  const to = Math.max(startVerse, endVerse);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return [];
  if (to - from > 200) {
    return chapter.verses
      .filter((v) => v.number >= from && v.number <= to)
      .sort((a, b) => a.number - b.number);
  }
  const result: ParsedVerse[] = [];
  for (let n = Math.max(1, Math.trunc(from)); n <= Math.trunc(to); n++) {
    const verse = chapter.byNumber.get(n);
    if (verse) result.push(verse);
  }
  return result;
}
