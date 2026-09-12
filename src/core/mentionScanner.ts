import type { BibleBook } from "./types";
import { BIBLE_BOOKS } from "../data/bibleBooks";
import { parseReference } from "./referenceParser";
import { frontmatterLength } from "./snippetExtractor";

/**
 * Finds scripture references in arbitrary vault notes.
 *
 * Two spellings occur in the vault:
 *
 *   [[1. Mose 49#14]]        wiki link, with alias and range too
 *   1Mo 49:14                plain running text
 *
 * For running text the expression is built from the book names and
 * abbreviations in the data, not guessed. A general pattern like "word number
 * colon number" would drag in clock times, page numbers and ratios; this way
 * it only matches what actually names a book.
 */

export interface Mention {
  book: BibleBook;
  chapter: number;
  startVerse: number;
  endVerse: number;
  /** The matched text, exactly as it sits in the file. */
  matchText: string;
  /** Line number, counted from 1. */
  line: number;
  /** Character position in the whole text. */
  offset: number;
  form: "wikilink" | "plain";
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Alternation of every book designation, longest first.
 *
 * The order matters: if "Mose" came before "1. Mose", the leading digit would
 * be left out of the match.
 *
 * Every designation appears in both Unicode spellings. The expression runs
 * against the *raw* file content, and on macOS an umlaut arrives either as one
 * character or as a letter plus a combining diaeresis, depending on the source
 * — from Finder, from a filename, from older programs. A decomposed
 * „Matthäus 24:14" was therefore simply not found, while `[[Matthäus 24#14]]`
 * still matched: wiki links go through `parseReference` and hence through
 * `normalizeBookKey`, which normalises.
 *
 * Normalising the haystack would be the wrong way round — it would shift every
 * character position that `extractSnippet` and "jump to line X" depend on. So
 * the needle exists twice instead; the `Set` throws away what coincides, and
 * for the 60 books without an umlaut nothing changes.
 */
let bookPattern: string | null = null;
function getBookPattern(): string {
  if (bookPattern) return bookPattern;
  const labels = new Set<string>();
  const merke = (wort: string) => {
    labels.add(wort.normalize("NFC"));
    labels.add(wort.normalize("NFD"));
  };
  for (const book of BIBLE_BOOKS) {
    merke(book.name);
    merke(book.shortName);
    for (const alias of book.abbreviations) merke(alias);
  }
  bookPattern = [...labels]
    .sort((a, b) => b.length - a.length)
    .map(escapeRegex)
    .join("|");
  return bookPattern;
}

/**
 * Designations that are also ordinary German words.
 *
 * "Termin Mi 5, 6 Uhr" is no Micah, "das ist mal 3, 5 so viel" no Malachi and
 * "es ist da 2, 3 Wochen her" no Daniel. But in German the comma also
 * separates list items, and that is exactly what these false alarms hang on.
 *
 * For these designations running text therefore requires the colon, which can
 * mean nothing else. "Mi 5:6" is still found, "Mi 5, 6" no longer. Wiki links
 * are unaffected — anyone writing `[[Micha 5#6]]` means it.
 */
const MEHRDEUTIG = new Set(["am", "da", "hi", "mi", "na", "mal", "ob", "job"]);

/**
 * The compiled running-text expression.
 *
 * The alternation covers some four hundred designations; recompiling it for
 * every document cost noticeable time across a whole vault. The expression
 * carries `g` and therefore `lastIndex` — it is reset before every use, and
 * since nothing here uses `await`, no second pass can slip in between.
 */
let plainPattern: RegExp | null = null;
function getPlainPattern(): RegExp {
  if (!plainPattern) {
    plainPattern = new RegExp(
      `(?<![\\w\\]])(${getBookPattern()})[ \\t]*(\\d{1,3})[ \\t]*([:,])[ \\t]*(\\d{1,3})(?:[ \\t]*[-–—][ \\t]*(\\d{1,3}))?`,
      "gi",
    );
  }
  plainPattern.lastIndex = 0;
  return plainPattern;
}

/**
 * Character position of every line, computed once per document.
 *
 * Before, each hit counted line breaks from the top — which turns quadratic
 * when a file holds many references. Measured against an invented but not
 * impossible file: 1000 hits 50 ms, 2000 172 ms, 4000 842 ms, 8000 2757 ms.
 * Since `indexFileInto` does not yield within a file, the interface froze for
 * that long — and again after every save.
 */
function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\n") starts.push(i + 1);
  }
  return starts;
}

/** Line number (from 1) for a character position. */
function lineOf(starts: number[], offset: number): number {
  let left = 0;
  let rechts = starts.length - 1;
  while (left < rechts) {
    const middle = (left + rechts + 1) >> 1;
    if (starts[middle] <= offset) left = middle;
    else rechts = middle - 1;
  }
  return left + 1;
}

export interface FindMentionsOptions {
  /**
   * Skip hits in the YAML frontmatter.
   *
   * For every mention the study pane shows the paragraph it sits in — and it
   * explicitly does not show the frontmatter. A hit there could not be
   * displayed at all: the snippet would start at the first paragraph of the
   * body, which does not contain the reference, and the highlight would sit on
   * someone else's text.
   *
   * For the plugin's own verse notes this has no effect — their assignment
   * comes from the `verse` field itself, not from this search.
   */
  skipFrontmatter?: boolean;
}

/**
 * Collects every scripture reference in a document.
 *
 * References without a verse ("[[1. Mose 49]]") are skipped: they name a
 * chapter, not a passage, and would otherwise show up as a mention on every
 * verse of that chapter.
 *
 * Positions are always absolute within the text passed in — even when the
 * frontmatter is skipped.
 */
export function findMentions(text: string, optionen: FindMentionsOptions = {}): Mention[] {
  if (!text) return [];
  const match: Mention[] = [];
  const belegt: [number, number][] = [];
  const bodyFrom = optionen.skipFrontmatter ? frontmatterLength(text) : 0;
  const starts = lineStarts(text);

  // 1) Wiki links. Target and anchor are read together.
  const wikiPattern = /\[\[([^\]|#\n]+?)(?:#([^\]|\n]+?))?(?:\|[^\]\n]*?)?\]\]/g;
  let m: RegExpExecArray | null;
  while ((m = wikiPattern.exec(text)) !== null) {
    const target = m[1].trim();
    const anchor = m[2]?.trim();
    const reference = parseReference(anchor ? `${target}#${anchor}` : target);
    if (!reference || reference.startVerse === null) continue;
    if (m.index < bodyFrom) continue;

    match.push({
      book: reference.book,
      chapter: reference.chapter,
      startVerse: reference.startVerse,
      endVerse: reference.endVerse ?? reference.startVerse,
      matchText: m[0],
      line: lineOf(starts, m.index),
      offset: m.index,
      form: "wikilink",
    });
    belegt.push([m.index, m.index + m[0].length]);
  }

  // 2) Running text. Anything already inside a wiki link does not count twice.
  /*
   * Only spaces and tabs inside, no `\s`.
   *
   * With `\s*` the expression ran across line and paragraph boundaries. A list
   *
   *     - Jes 40:8
   *
   *     - 12 Punkte
   *
   * was therefore read as *one* match "Jes 40:8\n\n- 12": the dash of the
   * second list item counted as a range dash. The result was Isaiah 40:8-12 —
   * four verses nobody mentioned, complete with badge and card. A scripture
   * reference always sits on one line.
   */
  /*
   * `belegt` is sorted by start (the expression runs left to right) and free
   * of overlaps, and the running-text matches also arrive in ascending order.
   * A single moving pointer is therefore enough; a `some()` across every wiki
   * link was the second quadratic term.
   */
  const pattern = getPlainPattern();
  let belegtAb = 0;
  while ((m = pattern.exec(text)) !== null) {
    while (belegtAb < belegt.length && belegt[belegtAb][1] <= m.index) belegtAb++;
    if (belegtAb < belegt.length && m.index >= belegt[belegtAb][0]) continue;

    // Ambiguous short forms only with a colon (see MEHRDEUTIG).
    if (m[3] === "," && MEHRDEUTIG.has(m[1].toLowerCase().replace(/[.\s]/g, ""))) continue;

    const reference = parseReference(m[0]);
    if (!reference || reference.startVerse === null) continue;
    if (m.index < bodyFrom) continue;

    match.push({
      book: reference.book,
      chapter: reference.chapter,
      startVerse: reference.startVerse,
      endVerse: reference.endVerse ?? reference.startVerse,
      matchText: m[0],
      line: lineOf(starts, m.index),
      offset: m.index,
      form: "plain",
    });
  }

  return match.sort((a, b) => a.offset - b.offset);
}

/**
 * A mention's link target if it is a wiki link — otherwise `null`.
 *
 * Needed by the study pane: the snippet is rendered as Markdown, and after
 * that all that remains of `[[1. Mose 1#1-3]]` is an `<a>`. What identifies it
 * again is its target — the same one Obsidian writes into `data-href`. Display
 * text after the pipe is not part of it.
 */
export function linkZiel(matchText: string): string | null {
  const match = /^!?\[\[([^\]|]+)(?:\|[^\]]*)?\]\]$/.exec(matchText.trim());
  return match ? match[1].trim() : null;
}

/** Does a mention cover the verse being looked for? */
export function mentionCoversVerse(
  mention: Mention,
  book: BibleBook,
  chapter: number,
  verse: number,
): boolean {
  return (
    mention.book.number === book.number &&
    mention.chapter === chapter &&
    verse >= mention.startVerse &&
    verse <= mention.endVerse
  );
}

/** Key for the index: "1. Mose 49:14". */
export function verseKey(book: BibleBook, chapter: number, verse: number): string {
  return `${book.name} ${chapter}:${verse}`;
}

/** Every verse key a mention covers. */
export function mentionKeys(mention: Mention): string[] {
  const key: string[] = [];
  for (let v = mention.startVerse; v <= mention.endVerse; v++) {
    key.push(verseKey(mention.book, mention.chapter, v));
  }
  return key;
}
