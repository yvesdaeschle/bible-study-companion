/**
 * Splits a chapter file from the vault into individual verses.
 *
 * Layout of the files in Resources/Bibel/:
 *
 *     # 1. Mose 49
 *
 *     [[1. Mose 48|← 1. Mose 48]] | [[1. Mose]] | [[1. Mose 50|1. Mose 50 →]]
 *     ***
 *
 *     ###### 14
 *     Ịssachar ist ein Esel mit starken Knochen, …
 *
 *     ###### 15
 *     Er wird sehen, …
 *
 * The heading, the navigation line and the separator all sit before the first
 * "###### N" and therefore drop out by themselves.
 *
 * Besides the text, the parser reports the character positions of the verse
 * text in the original. That lets the write path place highlights without
 * rebuilding the file — only the affected stretch is replaced.
 */

export interface ParsedVerse {
  number: number;
  /** Verse text without surrounding blank lines, exactly as it sits in the file. */
  text: string;
  /** Index of the first character of `text` in the source. */
  textStart: number;
  /** Index just past the last character of `text`. */
  textEnd: number;
}

export interface ParsedChapter {
  verses: ParsedVerse[];
  byNumber: Map<number, ParsedVerse>;
}

/** Verse heading: six hashes, a space, a number, nothing else. */
const VERSE_HEADING = /^######[ \t]+(\d+)[ \t]*$/gm;

export function parseChapter(markdown: string): ParsedChapter {
  const verses: ParsedVerse[] = [];
  const byNumber = new Map<number, ParsedVerse>();
  if (!markdown) return { verses, byNumber };

  // Collect every heading first, then assign the gaps between them.
  const kopfzeilen: { number: number; blockStart: number }[] = [];
  VERSE_HEADING.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = VERSE_HEADING.exec(markdown)) !== null) {
    kopfzeilen.push({
      number: Number(match[1]),
      blockStart: match.index + match[0].length,
    });
  }

  for (let i = 0; i < kopfzeilen.length; i++) {
    const header = kopfzeilen[i];
    const nextOne = kopfzeilen[i + 1];
    // The block runs to the next heading, or to the end of the file. The next
    // heading's `blockStart` points past its own text, so the search goes
    // backwards from there.
    const blockEnde =
      nextOne === undefined
        ? markdown.length
        : markdown.lastIndexOf("\n######", nextOne.blockStart);

    const raw = markdown.slice(header.blockStart, blockEnde < 0 ? markdown.length : blockEnde);

    // Leading and trailing blank lines are not part of the verse.
    const vorne = raw.length - raw.replace(/^\s+/, "").length;
    const text = raw.trim();
    const textStart = header.blockStart + vorne;

    const verse: ParsedVerse = {
      number: header.number,
      text,
      textStart,
      textEnd: textStart + text.length,
    };

    // If a verse number appears twice, the first one wins.
    if (!byNumber.has(verse.number)) {
      verses.push(verse);
      byNumber.set(verse.number, verse);
    }
  }

  return { verses, byNumber };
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
  const ergebnis: ParsedVerse[] = [];
  for (let n = from; n <= to; n++) {
    const verse = chapter.byNumber.get(n);
    if (verse) ergebnis.push(verse);
  }
  return ergebnis;
}

/** Highest verse number present, 0 for an empty chapter. */
export function lastVerseNumber(chapter: ParsedChapter): number {
  return chapter.verses.reduce((max, v) => (v.number > max ? v.number : max), 0);
}
