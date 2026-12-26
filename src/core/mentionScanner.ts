import type { BibleBook, ScriptureRef } from "./types";
import { blankPaired, View, withoutCode } from "./codeSpans";
import { BIBLE_BOOKS } from "../data/bibleBooks";
import { parseReference } from "./referenceParser";
import { parseBibleLink } from "./pipeMigration";
import { frontmatterLength } from "./snippetExtractor";
import { compareEnds, versesOf, type LastVerseOf } from "./refRange";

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
  /** The last verse — in `endChapter` when that is set. */
  endVerse: number;
  /** Set only for a passage across chapters („1Mo 49:33-50:2“), see `ScriptureRef`. */
  endChapter?: number;
  /** The matched text, exactly as it sits in the file. */
  matchText: string;
  /** Line number, counted from 1. */
  line: number;
  /** Character position in the whole text. */
  offset: number;
  form: "wikilink" | "plain" | "markdown";
  /** Set when the reference stands in a frontmatter property named in `FindMentionsOptions.properties`. */
  property?: string;
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * A link whose display text names more than its anchor: `[[1. Mose 49#14|1Mo
 * 49:14, 15]]`, `[[1. Mose 49#33|1Mo 49:33-50:2]]`. The anchor sits on the
 * first verse so Obsidian finds a heading; the range lives in the display
 * text. Taken only when it starts at the anchor — anything else is prose.
 */
export function referenceWithAliasRange(reference: ScriptureRef, aliasText: string): ScriptureRef {
  const alias = aliasText.trim();
  const aliasReference = parseReference(alias);
  // „Joh 3:16, 18“ lists two verses rather than spanning three, as in running
  // text (`readPlainMatch`): only neighbours make a range with a comma.
  if (
    aliasReference?.startVerse != null &&
    /,\s*\d{1,3}$/.test(alias) &&
    aliasReference.endVerse !== aliasReference.startVerse + 1
  ) {
    return reference;
  }
  if (
    reference.startVerse !== null &&
    aliasReference &&
    aliasReference.startVerse !== null &&
    aliasReference.book.number === reference.book.number &&
    aliasReference.chapter === reference.chapter &&
    aliasReference.startVerse === reference.startVerse &&
    compareEnds(aliasReference, reference) > 0
  ) {
    return aliasReference;
  }
  return reference;
}

/** The fields of a mention that come from its reference. */
function passageOf(reference: ScriptureRef & { startVerse: number }): Pick<
  Mention,
  "book" | "chapter" | "startVerse" | "endVerse" | "endChapter"
> {
  const passage: Pick<Mention, "book" | "chapter" | "startVerse" | "endVerse" | "endChapter"> = {
    book: reference.book,
    chapter: reference.chapter,
    startVerse: reference.startVerse,
    endVerse: reference.endVerse ?? reference.startVerse,
  };
  if (reference.endChapter !== undefined) passage.endChapter = reference.endChapter;
  return passage;
}

/**
 * Space inside a reference: blank, tab, the non-breaking space and the thin
 * spaces (U+2009, U+202F) typeset text puts between a number and a name.
 *
 * Typeset web text often puts a non-breaking space (U+00A0) between „1.“ and
 * the book, so a pasted „1. Pet. 3:4“ was invisible to an expression that only
 * knew the blank. Never a line break — see `findMentions`.
 */
const GAP = "[ \\t\\u00a0\\u2009\\u202f]";

/** A range's dash: hyphen, en dash, em dash, hyphen (U+2010), non-breaking hyphen (U+2011), figure dash (U+2012), minus sign (U+2212). */
const DASH_CHARS = "-–—\\u2010\\u2011\\u2012\\u2212";
const DASH = `[${DASH_CHARS}]`;

const flexSpaces = (text: string): string => escapeRegex(text).replace(/ +/g, `${GAP}+`);

/**
 * One designation as a pattern.
 *
 * A book number may be written „1. Pet“, „1.Pet“, „1 Pet“ or „1Pet“. The data
 * lists some of these per book and not others, and each missing one was a
 * reference the search walked past. So the number is spelt out once here,
 * with its full stop and its space optional, instead of in every data row.
 */
function designationPattern(word: string): string {
  const numbered = /^([1-5])\.?\s*(\S.*)$/u.exec(word);
  if (!numbered) return flexSpaces(word);
  // „1\. Mose“: Obsidian escapes the full stop of a number at the start of a
  // line, so it is not read as a list. Counted in the real vault: 35 references.
  return `${numbered[1]}\\\\?\\.?${GAP}*${flexSpaces(numbered[2])}`;
}

/** A reference as `parseReference` reads it: an escaped book number („1\.“) unescaped. */
function parseWritten(text: string): ScriptureRef | null {
  return parseReference(text.replace(/^([1-5])\\\./, "$1."));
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
  const remember = (word: string) => {
    labels.add(word.normalize("NFC"));
    labels.add(word.normalize("NFD"));
  };
  for (const book of BIBLE_BOOKS) {
    remember(book.name);
    remember(book.shortName);
    for (const alias of book.abbreviations) remember(alias);
  }
  // „1pe“, „1.pe“ and „1. Pe“ come out as the same pattern; the Set keeps one.
  const patterns = new Set([...labels].map(designationPattern));
  bookPattern = [...patterns].sort((a, b) => b.length - a.length).join("|");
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
const AMBIGUOUS_SHORT_FORMS = new Set(["am", "da", "hi", "mi", "na", "ne", "mal", "ob", "job"]);

/** Is this designation also an ordinary German word? See `AMBIGUOUS_SHORT_FORMS`. */
export function isAmbiguousForm(designation: string): boolean {
  return AMBIGUOUS_SHORT_FORMS.has(designation.toLowerCase().replace(/[.\s]/g, ""));
}

/** „Uhr“ right behind a match: the numbers were a time. */
const CLOCK_AHEAD = new RegExp(`^${GAP}*Uhr\\b`);

/**
 * The compiled running-text expression.
 *
 * Groups: 1 book, 2 the full stop after it („Joh.“), 3 chapter, 4 `:` or `,`,
 * 5 verse, 6 end of a range — or the end chapter, when 7 follows: the end
 * verse of a passage across chapters („1Mo 49:33-50:2“). That end needs the
 * dash and the colon; „Jes 1:18, 19:5“ stays two passages.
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
      `(?<![\\p{L}\\p{M}\\p{N}_\\]])(${getBookPattern()})(\\.?)${GAP}*(\\d{1,3})${GAP}*([:,])${GAP}*(\\d{1,3})(?!\\d)(?:${GAP}*(?:${DASH}${GAP}*(\\d{1,3})(?!\\d)(?:${GAP}*:${GAP}*(\\d{1,3})(?!\\d))?|,${GAP}*(\\d{1,3})(?![\\p{L}\\d])))?`,
      "giu",
    );
  }
  plainPattern.lastIndex = 0;
  return plainPattern;
}

/**
 * Sticky matcher for a numbered book designation followed by a chapter/verse number
 * (e.g. `2. Mose 1`, `2 Tim 3`, `2Jo 3`). Used to keep a trailing comma verse
 * from swallowing the leading digit of a following numbered book.
 */
let numberedBookAhead: RegExp | null = null;
function startsNumberedBookAt(text: string, offset: number): boolean {
  if (!numberedBookAhead) {
    const labels = new Set<string>();
    for (const book of BIBLE_BOOKS) {
      for (const word of [book.name, book.shortName, ...book.abbreviations]) {
        if (!/^[1-5]/.test(word)) continue;
        labels.add(word.normalize("NFC"));
        labels.add(word.normalize("NFD"));
      }
    }
    const alternation = [...new Set([...labels].map(designationPattern))]
      .sort((a, b) => b.length - a.length)
      .join("|");
    numberedBookAhead = new RegExp(`(?:${alternation})\\.?${GAP}*\\d{1,3}(?!\\d)`, "iy");
  }
  numberedBookAhead.lastIndex = offset;
  return numberedBookAhead.test(text);
}

/** A book number at the start of a match: „1. “, „1.“, „1 “, „1“, „1\. “. */
const LEADING_NUMBER = new RegExp(`^[1-5]\\\\?\\.?${GAP}*`);

/** A range at the end of a match: „ - 700“ or „, 700“. */
const RANGE_TAIL = new RegExp(`${GAP}*(?:${DASH}|,)${GAP}*\\d{1,3}$`);

/** A bare comma verse tail that was dropped from a running-text match: `, 4`. */
const DROPPED_COMMA_TAIL = new RegExp(`^${GAP}*,${GAP}*\\d{1,3}$`);

/** The end verse of a passage across chapters at the end of a match: „:2“ in „49:33-50:2“. */
const CROSS_CHAPTER_TAIL = new RegExp(`${GAP}*:${GAP}*\\d{1,3}$`);

/**
 * Reads a running-text match — without its range if only the range is wrong.
 *
 * Found in the real vault: „Jesaja 53:5  - 700 Jahre vorher“, with a
 * non-breaking space before the dash. The dash was read as a range to verse
 * 700, the reference failed as a whole, and a verse that is plainly named was
 * dropped. Once the non-breaking space counted as space, that became possible.
 */
function readPlainMatch(m: RegExpExecArray): { reference: ScriptureRef; matchText: string } | null {
  let matched = m[0];
  if (m[7] !== undefined) {
    const across = parseWritten(matched);
    if (across) return { reference: across, matchText: matched };
    // „Ps 23:1-4:6“ names no passage across chapters; what is left is read
    // as before the end verse existed: „Ps 23:1-4“.
    matched = matched.replace(CROSS_CHAPTER_TAIL, "");
  }

  const whole = parseWritten(matched);
  if (whole) {
    return { reference: whole, matchText: matched };
  }
  if (m[6] === undefined && m[8] === undefined) return null;
  const single = matched.replace(RANGE_TAIL, "");
  const reference = parseWritten(single);
  return reference ? { reference, matchText: single } : null;
}

/**
 * A book-less continuation right behind a reference: „; 38:17“, „, 38:17“,
 * „; 38:17-19“. Groups: 1 the separator with its spaces, 2 chapter and verse,
 * 3 end of a range.
 *
 * Publications name the book once and list the rest as `chapter:verse`:
 * „Jesaja 1:18; 38:17“. The main expression needs a book name in front of
 * every reference — that is what keeps clock times and ratios out — so it
 * only ever saw the first passage. Here the book comes from the reference in
 * front instead, and the colon is mandatory: „Jes 1:18; 38“ names nothing.
 * The hyphen is the only range form, the same conservative subset as in
 * running text; it may end in another chapter („; 38:17-39:2“). Spaces and
 * tabs only, never a line break.
 */
const CONTINUATION = new RegExp(
  `(${GAP}*[;,]${GAP}*)(\\d{1,3}${GAP}*:${GAP}*\\d{1,3}(?!\\d))(?:${GAP}*${DASH}${GAP}*(\\d{1,3})(?!\\d)(?:${GAP}*:${GAP}*\\d{1,3}(?!\\d))?)?`,
  "y",
);

/** „:5“ directly after a comma verse: the comma number was a chapter. */
const CHAPTER_COLON_AHEAD = new RegExp(`${GAP}*:${GAP}*\\d`, "y");

interface Continuation {
  reference: ScriptureRef;
  matchText: string;
  offset: number;
}

/**
 * Reads the chain of continuations that starts at `from`.
 *
 * Every continuation inherits `book`. Validation goes through
 * `parseReference`, so chapter bounds, `MAX_VERSE` and one-chapter books stay
 * decided in one place. An end verse that is no verse („38:17 - 700 Jahre“)
 * is dropped and the single verse kept, as for the first passage. The chain
 * ends at the first thing that is no valid continuation.
 *
 * Like the other expressions this one carries state (`lastIndex`); nothing
 * here uses `await`, so no second pass can slip in between.
 */
function readContinuations(
  text: string,
  from: number,
  book: BibleBook,
): { found: Continuation[]; end: number } {
  const found: Continuation[] = [];
  let position = from;
  for (;;) {
    CONTINUATION.lastIndex = position;
    const m = CONTINUATION.exec(text);
    if (!m) break;

    const withRange = m[0].slice(m[1].length);
    let matchText = withRange;
    let reference = parseReference(`${book.name} ${withRange.replace(/\s+/g, "")}`);
    if (!reference && m[3] !== undefined) {
      matchText = m[2];
      reference = parseReference(`${book.name} ${m[2].replace(/\s+/g, "")}`);
    }
    if (!reference || reference.book.number !== book.number) break;

    found.push({ reference, matchText, offset: m.index + m[1].length });
    position = m.index + m[1].length + matchText.length;
  }
  return { found, end: position };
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
  let right = starts.length - 1;
  while (left < right) {
    const middle = (left + right + 1) >> 1;
    if (starts[middle] <= offset) left = middle;
    else right = middle - 1;
  }
  return left + 1;
}

function continuationMention(next: Continuation, starts: number[]): Mention {
  const { reference } = next;
  return {
    ...passageOf({ ...reference, startVerse: reference.startVerse ?? 1 }),
    matchText: next.matchText,
    line: lineOf(starts, next.offset),
    offset: next.offset,
    form: "plain",
  };
}

interface FindMentionsOptions {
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
  /**
   * Frontmatter properties whose values count like running text, even with
   * `skipFrontmatter` — „Eigenschaften mit Bibelstellen“ in the settings
   * (`tagestext: Joh 3:16`). A hit there carries the property's name.
   */
  properties?: readonly string[];
}

/**
 * Inline code holding nothing but a reference counts (E8): `` `Joh 3:16` `` is
 * a reference set apart, not a code example. Longer code does not.
 */
function soleReference(content: string): boolean {
  const trimmed = content.trim();
  if (trimmed === "" || trimmed.length > 40) return false;
  const reference = parseWritten(trimmed);
  return reference !== null && reference.startVerse !== null;
}

/**
 * Where in the frontmatter the named properties' values stand: the rest of a
 * `name: value` line, and the items of a block list below it. Top-level keys
 * only; a nested key of the same name is someone else's.
 */
function propertyRanges(text: string, frontmatterEnd: number, names: readonly string[]): { from: number; to: number; name: string }[] {
  if (frontmatterEnd === 0 || names.length === 0) return [];
  const wanted = new Set(names.map((name) => name.normalize("NFC").trim()).filter(Boolean));
  const ranges: { from: number; to: number; name: string }[] = [];
  let current: string | null = null;
  let position = 0;
  for (const line of text.slice(0, frontmatterEnd).split("\n")) {
    const cleanLine = line.replace(/\r$/, "");
    const key = /^([^\s:#][^:]*?)[ \t]*:(?=[ \t]|$)/.exec(cleanLine);
    if (key) {
      const normalizedKey = key[1].normalize("NFC");
      current = wanted.has(normalizedKey) ? normalizedKey : null;
      if (current !== null) ranges.push({ from: position + key[0].length, to: position + cleanLine.length, name: current });
    } else if (current !== null && /^[ \t]*-[ \t]/.test(cleanLine)) {
      ranges.push({ from: position, to: position + cleanLine.length, name: current });
    } else if (cleanLine.trim() !== "" && !cleanLine.trimStart().startsWith("#") && !/^[ \t]/.test(cleanLine)) {
      current = null;
    }
    position += line.length + 1;
  }
  return ranges;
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
export function findMentions(source: string, options: FindMentionsOptions = {}): Mention[] {
  if (!source) return [];
  // A reference in code or comments is an example or hidden, not a mention
  // (see `codeSpans.ts`) — unless inline code holds nothing but the reference.
  // Frontmatter is separated first so a ``` inside YAML cannot blank the body.
  // Same length, so every position below still points into `source`.
  const fmLen = frontmatterLength(source);
  const bodyFrom = options.skipFrontmatter ? fmLen : 0;
  const bodyRaw = fmLen > 0 ? source.slice(fmLen) : source;
  let bodyText = withoutCode(bodyRaw, soleReference);
  if (bodyText.includes("<!--") || bodyText.includes("%%") || bodyText.includes("$$")) {
    const bodyView = new View(bodyText);
    blankPaired(bodyView, "<!--", "-->");
    blankPaired(bodyView, "%%", "%%");
    blankPaired(bodyView, "$$", "$$");
    bodyText = bodyView.text();
  }
  const text = fmLen > 0 ? source.slice(0, fmLen) + bodyText : bodyText;
  const match: Mention[] = [];
  const taken: [number, number][] = [];
  const starts = lineStarts(text);
  const propertyAt = (() => {
    const ranges = propertyRanges(text, bodyFrom, options.properties ?? []);
    return (offset: number) => ranges.find((range) => offset >= range.from && offset < range.to)?.name;
  })();
  /** Whether a hit at `offset` is reported: in the body, or in a named property. */
  const counts = (offset: number) => offset >= bodyFrom || propertyAt(offset) !== undefined;
  const withProperty = (mention: Mention): Mention => {
    const property = mention.offset < bodyFrom ? propertyAt(mention.offset) : undefined;
    return property === undefined ? mention : { ...mention, property };
  };

  // 1) Wiki links. Target and anchor are read together.
  const wikiPattern = /\[\[([^[\]|#\n]{1,300}?)(?:#([^[\]|\n]{1,100}?))?(?:\\?\|([^[\]\n]{0,300}?))?\]\]/g;
  let m: RegExpExecArray | null;
  while ((m = wikiPattern.exec(text)) !== null) {
    // Reserve every wiki link (including non-Bible note titles) so later
    // passes never extract plain references from inside `[[...]]`.
    taken.push([m.index, m.index + m[0].length]);
    const target = m[1].trim();
    const anchor = m[2]?.trim();
    const targetReference = parseBibleLink(anchor ? `${target}#${anchor}` : target);
    const reference =
      targetReference && m[3] ? referenceWithAliasRange(targetReference, m[3]) : targetReference;
    if (!reference || reference.startVerse === null) continue;
    if (!counts(m.index)) continue;

    match.push({
      ...passageOf({ ...reference, startVerse: reference.startVerse }),
      matchText: m[0],
      line: lineOf(starts, m.index),
      offset: m.index,
      form: "wikilink",
    });

    for (const next of readContinuations(text, m.index + m[0].length, reference.book).found) {
      match.push(continuationMention(next, starts));
    }
  }

  // 2) Standard Markdown links: [alias](target) (not images ![...](...))
  // The wiki links are in reading order, and so are these matches: one moving
  // pointer, as in the running-text pass below.
  const mdPattern = /\[([^[\]\n]{1,300}?)\]\(([^)\n]{1,2000}?)\)/g;
  const wikiSpans = [...taken];
  let wikiFrom = 0;
  while ((m = mdPattern.exec(text)) !== null) {
    if (m.index > 0 && text[m.index - 1] === "!") continue;
    const from = m.index;
    const to = m.index + m[0].length;
    while (wikiFrom < wikiSpans.length && wikiSpans[wikiFrom][1] <= from) wikiFrom++;
    if (wikiFrom < wikiSpans.length && from >= wikiSpans[wikiFrom][0]) continue;

    const rawTarget = m[2].trim();
    const targetReference = parseBibleLink(rawTarget);
    const reference =
      targetReference && m[1]
        ? referenceWithAliasRange(targetReference, m[1])
        : targetReference;
    if (!reference || reference.startVerse === null) continue;
    if (!counts(m.index)) continue;

    match.push({
      ...passageOf({ ...reference, startVerse: reference.startVerse }),
      matchText: m[0],
      line: lineOf(starts, m.index),
      offset: m.index,
      form: "markdown",
    });
    taken.push([from, to]);

    for (const next of readContinuations(text, to, reference.book).found) {
      match.push(continuationMention(next, starts));
    }
  }

  taken.sort((a, b) => a[0] - b[0]);

  // 3) Running text. Anything already inside a link does not count twice.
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
   * `taken` is sorted by start (the expression runs left to right) and free
   * of overlaps, and the running-text matches also arrive in ascending order.
   * A single moving pointer is therefore enough; a `some()` across every wiki
   * link was the second quadratic term.
   */
  const pattern = getPlainPattern();
  let takenFrom = 0;
  while ((m = pattern.exec(text)) !== null) {
    while (takenFrom < taken.length && taken[takenFrom][1] <= m.index) takenFrom++;
    if (takenFrom < taken.length && m.index >= taken[takenFrom][0]) continue;

    /*
     * Only with a colon: ambiguous short forms (see AMBIGUOUS_SHORT_FORMS) — and any
     * designation followed by a full stop.
     *
     * In the real vault a stop-abbreviation before „chapter, verse“ was never
     * a reference: „Abs. 6, 7“, „Ca. 1,5“, „Bd. 2, 197“, „Vers. 8,9“. And
     * „nach Rom. 12,5 Stunden“ is a sentence end plus a decimal comma, which
     * would otherwise read as Romans 12:5. WOL writes the colon throughout.
     */
    const ambiguous = isAmbiguousForm(m[1]);
    if (m[4] === "," && (m[2] === "." || ambiguous)) {
      continue;
    }
    if (m[4] === ",") {
      const commaOffset = m[0].indexOf(",", m[1].length + m[2].length + m[3].length);
      let verseStart = m.index + commaOffset + 1;
      while (verseStart < text.length && /[ \t\u00a0\u2009\u202f]/.test(text[verseStart])) verseStart++;
      if (startsNumberedBookAt(text, verseStart)) {
        pattern.lastIndex = verseStart;
        continue;
      }
    }
    /*
     * A colon rules out a list, not a clock: „am 9:15“, „Am 5:10 Uhr“, „Am 08:15“.
     * A book is capitalised; written small, these forms are the ordinary words.
     */
    if (
      ambiguous &&
      (m[1] === m[1].toLowerCase() ||
        /^0\d/.test(m[3]) ||
        CLOCK_AHEAD.test(text.slice(m.index + m[0].length, m.index + m[0].length + 20)))
    ) {
      continue;
    }

    /*
     * „Jes 1:18, 19:5“: the main expression reads „1:18, 19“ as a comma
     * range, but the „:5“ behind it shows that 19 is a chapter. Likewise,
     * „1Mo 1:1, 2. Mose 1:1“ starts a numbered book at the comma digit.
     * Keep only the first passage; the continuation or next pass finds what follows.
     */
    let reading: { reference: ScriptureRef; matchText: string } | null;
    CHAPTER_COLON_AHEAD.lastIndex = m.index + m[0].length;
    const commaDigitOffset = m[8] !== undefined ? m.index + m[0].length - m[8].length : -1;
    if (
      m[8] !== undefined &&
      (CHAPTER_COLON_AHEAD.test(text) || startsNumberedBookAt(text, commaDigitOffset))
    ) {
      const single = m[0].replace(RANGE_TAIL, "");
      const ref = parseWritten(single);
      reading = ref ? { reference: ref, matchText: single } : null;
    } else {
      reading = readPlainMatch(m);
    }
    if (!reading) {
      /*
       * A book number that makes no valid reference was a list number.
       *
       * „3. Joh 14:27“ in a numbered list: 3. Johannes has one chapter, so the
       * match fails — and without this the expression moved on past „Joh“ and
       * John 14:27 was lost. Searching again right after the number finds it.
       * Where the number does make a valid reference („1. Joh 5:4“), it stays
       * the book number.
       */
      const number = LEADING_NUMBER.exec(m[1]);
      if (number) pattern.lastIndex = m.index + number[0].length;
      continue;
    }
    const { reference, matchText } = reading;
    if (reference.startVerse === null) continue;
    if (!counts(m.index)) continue;

    match.push({
      ...passageOf({ ...reference, startVerse: reference.startVerse }),
      matchText,
      line: lineOf(starts, m.index),
      offset: m.index,
      form: "plain",
    });

    /*
     * The chain starts behind the reported text. If the match was shortened
     * because of a bare-number comma verse („Ps 23:1, 4; 27:1“), nothing
     * follows there and the chain is tried behind the consumed text instead;
     * the bare number itself stays unreported.
     */
    let chain = readContinuations(text, m.index + matchText.length, reference.book);
    const droppedComma = m[0].slice(matchText.length);
    if (chain.found.length === 0 && DROPPED_COMMA_TAIL.test(droppedComma)) {
      const droppedDigitOffset = m.index + m[0].length - (m[8]?.length ?? 0);
      if (m[8] === undefined || !startsNumberedBookAt(text, droppedDigitOffset)) {
        chain = readContinuations(text, m.index + m[0].length, reference.book);
      }
    }
    for (const next of chain.found) match.push(continuationMention(next, starts));
    if (chain.found.length > 0) {
      pattern.lastIndex = Math.max(pattern.lastIndex, chain.end);
    } else if (matchText.length < m[0].length) {
      /*
       * The dropped tail may begin the next reference: in „Joh 3:16, 1Ti 2:5“
       * the expression read „, 1“ as a comma verse, and „1Ti 2:5“ was lost
       * once the search went on behind it. It goes on behind the reported text.
       */
      pattern.lastIndex = m.index + matchText.length;
    }
  }

  // 4) Single-chapter books without a chapter: „Jud 5“, „Phlm 10“.
  for (const mention of findSingleChapterMentions(text, match, taken, starts)) {
    if (counts(mention.offset)) match.push(mention);
  }

  return match.map(withProperty).sort((a, b) => a.offset - b.offset);
}

/**
 * The highest verse of each single-chapter book. A number above it is no
 * verse of the book — „Judas 30 Silberstücke“ is a sum, not Jude 30.
 */
const SINGLE_CHAPTER_VERSES: Record<number, number> = { 31: 21, 57: 25, 63: 13, 64: 14, 65: 25 };

/**
 * Designations that are words or names as well: „ob“ is German, „Judas“ a
 * name. After them the number must not be followed by a noun — „Ob 3 Leute
 * kommen“ and „Judas 30 Silberstücke“ count something; „Judas 5 und 6“,
 * „Ob 3.“ and „(Judas 5)“ are references. German capitalises its nouns, which
 * is what tells the two apart. The full names count as such too:
 * „2. Johannes 3 Kapitel“.
 */
function wordLike(designation: string, book: BibleBook): boolean {
  const bare = designation.replace(/[.\s\\]/g, "").toLowerCase();
  return (
    AMBIGUOUS_SHORT_FORMS.has(bare) ||
    bare === "jude" ||
    bare === book.name.replace(/[.\s]/g, "").toLowerCase()
  );
}

let singleChapterPattern: RegExp | null = null;
function getSingleChapterPattern(): RegExp {
  if (!singleChapterPattern) {
    const labels = new Set<string>();
    for (const book of BIBLE_BOOKS) {
      if (book.chapters !== 1) continue;
      for (const word of [book.name, book.shortName, ...book.abbreviations]) {
        labels.add(word.normalize("NFC"));
        labels.add(word.normalize("NFD"));
      }
    }
    const alternation = [...new Set([...labels].map(designationPattern))].sort((a, b) => b.length - a.length).join("|");
    // Groups: 1 book, 2 its full stop, 3 verse, 4 end of a range, 5 a comma verse.
    singleChapterPattern = new RegExp(
      `(?<![\\p{L}\\p{M}\\p{N}_\\]])(${alternation})(\\.?)${GAP}+(\\d{1,2})(?:${GAP}*${DASH}${GAP}*(\\d{1,2})|${GAP}*,${GAP}*(\\d{1,2}))?(?![${DASH_CHARS}\\p{L}\\d]|${GAP}*:)`,
      "giu",
    );
  }
  singleChapterPattern.lastIndex = 0;
  return singleChapterPattern;
}

/**
 * „Jud 5“, „Phlm 10“, „2Joh 7“: a single-chapter book cited without its
 * chapter, as the plugin itself and the publications write it. Runs after the
 * other passes; a place they already read is skipped, so „Jud 1:5“ and
 * `[[Judas#5]]` count once. „Ob“ keeps its capital and every hit is checked
 * against the book's verse count.
 */
function findSingleChapterMentions(
  text: string,
  found: readonly Mention[],
  taken: readonly [number, number][],
  starts: number[],
): Mention[] {
  // Sorted, and the matches below arrive in order: one moving pointer.
  const spans = [
    ...taken,
    ...found.map((mention) => [mention.offset, mention.offset + mention.matchText.length] as const),
  ].sort((a, b) => a[0] - b[0]);
  let spanFrom = 0;
  const result: Mention[] = [];
  const pattern = getSingleChapterPattern();
  let m: RegExpExecArray | null;
  while ((m = pattern.exec(text)) !== null) {
    const from = m.index;
    while (spanFrom < spans.length && spans[spanFrom][1] <= from) spanFrom++;
    if (spanFrom < spans.length && spans[spanFrom][0] < from + m[0].length) continue;
    // Dotted abbreviation before a comma list („Jud. 5, 6“) stays quiet, matching Pass 3.
    if (m[2] === "." && m[5] !== undefined) continue;
    const designation = m[1];
    const book = parseWritten(`${designation} 1:1`)?.book;
    if (!book || book.chapters !== 1) continue;
    if (/^ob$/i.test(designation) && designation !== "Ob") continue;
    const last = SINGLE_CHAPTER_VERSES[book.number] ?? 0;
    const start = Number(m[3]);
    if (start < 1 || start > last) continue;

    let end = start;
    let matchText = m[0];
    const commaDigitAt = m[5] !== undefined ? from + m[0].length - m[5].length : -1;
    const commaStartsBook = m[5] !== undefined && startsNumberedBookAt(text, commaDigitAt);
    if (m[4] !== undefined && Number(m[4]) > start && Number(m[4]) <= last) {
      end = Number(m[4]);
    } else if (m[5] !== undefined && !commaStartsBook && Number(m[5]) === start + 1) {
      end = start + 1;
    } else if (m[4] !== undefined || m[5] !== undefined) {
      matchText = matchText.replace(RANGE_TAIL, "");
      pattern.lastIndex = from + matchText.length;
    }
    const behind = text.slice(from + matchText.length, from + matchText.length + 40);
    if (wordLike(designation, book) && /^[ \t\u00a0\u2009\u202f]+\p{Lu}/u.test(behind)) continue;
    // „Ob 3 von ihnen“ at the start of a sentence (including blockquote/list lines) opens a clause; „und Ob 3 dazu“ names the book. „Judas 3 mal“ counts.
    const lineStart = from <= 0 ? 0 : text.lastIndexOf("\n", from - 1) + 1;
    const beforeOnLine = text.slice(lineStart, from);
    const opensSentence =
      /^[ \t]*(?:>[ \t]*)*(?:(?:[-*+]|\d+[.)])[ \t]+)?$/.test(beforeOnLine) ||
      /[.!?:][ \t\u00a0\u2009\u202f]*$/.test(beforeOnLine);
    if (/^ob$/i.test(designation) && opensSentence && /^[ \t\u00a0\u2009\u202f]+\p{L}/u.test(behind)) continue;
    if (wordLike(designation, book) && /^[ \t\u00a0\u2009\u202f]+mal\b/u.test(behind)) continue;

    result.push({
      book,
      chapter: 1,
      startVerse: start,
      endVerse: end,
      matchText,
      line: lineOf(starts, from),
      offset: from,
      form: "plain",
    });
  }
  return result;
}

/**
 * A mention's link target if it is a wiki link — otherwise `null`.
 *
 * Needed by the study pane: the snippet is rendered as Markdown, and after
 * that all that remains of `[[1. Mose 1#1-3]]` is an `<a>`. What identifies it
 * again is its target — the same one Obsidian writes into `data-href`. Display
 * text after the pipe is not part of it.
 */
export function linkTarget(matchText: string): string | null {
  const trimmed = matchText.trim();
  const wikiMatch = /^!?\[\[([^\]|]+?)(?:\\?\|[^\]]*)?\]\]$/.exec(trimmed);
  if (wikiMatch) return wikiMatch[1].trim();

  const mdMatch = /^\[([^\]\n]*)\]\(([^)\n]+)\)$/.exec(trimmed);
  if (mdMatch) {
    let target = mdMatch[2].trim();
    target = target.replace(/\s+["'][^"']*["']$/, "").trim();
    if (target.startsWith("<") && target.endsWith(">")) target = target.slice(1, -1).trim();
    try {
      target = decodeURIComponent(target);
    } catch {
      // ignore malformed encoding
    }
    return target;
  }

  return null;
}

/** Key for the index: "1. Mose 49:14". */
export function verseKey(book: BibleBook, chapter: number, verse: number): string {
  return `${book.name} ${chapter}:${verse}`;
}

/**
 * Every verse key a mention covers.
 *
 * Across chapters the first chapter's part runs to its last verse, which only
 * the chapter file knows — `lastVerseOf` says it. Without it the part runs to
 * `MAX_VERSE`: a few keys no verse will ever ask for, but none missing.
 */
export function mentionKeys(mention: Mention, lastVerseOf?: LastVerseOf): string[] {
  return versesOf(mention, lastVerseOf).map(({ chapter, verse }) => verseKey(mention.book, chapter, verse));
}

