import type { ScriptureRef } from "./types";
import { blankAll, blankFences, blankInlineCode, blankPaired, View } from "./codeSpans";
import { findMentions, isAmbiguousForm, type Mention } from "./mentionScanner";
import { buildLink } from "./insertBuilders";
import { frontmatterLength } from "./snippetExtractor";
import { isTableRow } from "./tableRow";

/**
 * Turns scripture references in running text into wiki links:
 *
 *     Siehe 1Mo 49:14.          →  Siehe [[1. Mose 49#14|1Mo 49:14]].
 *     Jes 1:18; 38:17-19        →  [[Jesaja 1#18|Jes 1:18]]; [[Jesaja 38#17|Jes 38:17-19]]
 *     1Mo 49:33–50:2            →  [[1. Mose 49#33|1Mo 49:33-50:2]]
 *
 * What counts as a reference is exactly what the mention search finds
 * (`findMentions`) — so the rules there hold here too: chains with `;`,
 * never across a line. One thing is narrower: short forms that are German
 * words too („Mi 7:18 Gottesdienst“, „Ob 3“) count as mentions, but are not
 * rewritten unasked, nor is what reads as a time: „Markus 9:30 im Büro“, „8:15 Uhr“.
 * A wrong card is forgotten; a wrong link stays in the note.
 *
 * The anchor sits on the first verse, the display text is the short form, as
 * the quick-insert link and the short-name commands write it (`buildLink`).
 * Only so does Obsidian's own navigation find a heading; the range lives in
 * the display text, where the mention search reads it back.
 *
 * Left alone:
 *  - the frontmatter — property values are data other tools read;
 *  - fenced code and inline code — that is where syntax is written down;
 *  - every existing link, embed and URL, whatever it points at — a
 *    reference inside `[[Meine Notiz zu Joh 3:16]]` is part of a link;
 *  - comments (`%% … %%`, `<!-- … -->`), math blocks and HTML tags;
 *  - headings — other notes link to them by their wording, and a link in a
 *    heading would change that wording.
 *
 * Which *files* stay out (Bible folder, excluded folders) is
 * the caller's decision; see `obsidian/pipeMigrationRunner.ts`.
 */

export interface LinkConversion {
  /** Character position of the reference in the text. */
  offset: number;
  /** The reference as it stood. */
  original: string;
  /** The wiki link that replaces it. */
  replacement: string;
  /** Line number, counted from 1. */
  line: number;
}

/** The next `needle` on the line of `from`, or -1. Each search picks up where the last ended, so a whole pass stays linear. */
function lineSearch(text: string): (needle: string, from: number) => number {
  const last = new Map<string, { from: number; found: number }>();
  const ahead = (needle: string, from: number): number => {
    const known = last.get(needle);
    if (known && known.from <= from && (known.found === -1 || known.found >= from)) return known.found;
    const found = text.indexOf(needle, from);
    last.set(needle, { from, found });
    return found;
  };
  return (needle, from) => {
    const found = ahead(needle, from);
    const lineEnd = ahead("\n", from);
    return found !== -1 && (lineEnd === -1 || found < lineEnd) ? found : -1;
  };
}

/** Blanks what `endOf` recognises at an opening bracket, with a leading `!`. `endOf` answers with the end, or -1. */
function blankBracketed(view: View, endOf: (text: string, on: ReturnType<typeof lineSearch>, open: number) => number): void {
  const text = view.text();
  const on = lineSearch(text);
  let open = text.indexOf("[");
  while (open !== -1) {
    const end = endOf(text, on, open);
    if (end !== -1) view.blank(text[open - 1] === "!" ? open - 1 : open, end);
    open = text.indexOf("[", end === -1 ? open + 1 : end);
  }
}

/**
 * `[[a]]`, `[a](b)`, `[a][b]`, in that order. No limit on their length: a link
 * stays a link however long its URL or its text.
 */
function blankLinks(view: View): void {
  blankBracketed(view, (text, on, open) => {
    if (text[open + 1] !== "[") return -1;
    const close = on("]", open + 2);
    if (close === -1 || text[close + 1] !== "]") return -1;
    const nextOpen = on("[", open + 2);
    if (nextOpen !== -1 && nextOpen < close) return -1;
    return close + 2;
  });
  blankBracketed(view, (text, on, open) => {
    const close = on("]", open + 1);
    if (close === -1 || text[close + 1] !== "(") return -1;
    const nextOpen = on("[", open + 1);
    if (nextOpen !== -1 && nextOpen < close) return -1;
    const end = on(")", close + 2);
    return end === -1 ? -1 : end + 1;
  });
  blankBracketed(view, (text, on, open) => {
    const close = on("]", open + 1);
    if (close === -1 || text[close + 1] !== "[") return -1;
    const nextOpen = on("[", open + 1);
    if (nextOpen !== -1 && nextOpen < close) return -1;
    const end = on("]", close + 2);
    return end === -1 ? -1 : end + 1;
  });
}

/** Every URL, found from its `://` back to the scheme: a scan forward from each word goes quadratic on „a-a-a-…“. */
function blankUrls(view: View): void {
  const text = view.text();
  let separator = text.indexOf("://");
  while (separator !== -1) {
    let from = separator;
    while (from > 0 && /[a-z0-9+.-]/i.test(text[from - 1])) from--;
    while (from < separator && !(/[a-z]/i.test(text[from]) && (from === 0 || !/\w/.test(text[from - 1])))) from++;
    const rest = /[^\s<>]+/y;
    rest.lastIndex = separator + 3;
    const tail = from < separator ? rest.exec(text) : null;
    if (tail) view.blank(from, separator + 3 + tail[0].length);
    separator = text.indexOf("://", tail ? separator + 3 + tail[0].length : separator + 3);
  }
}

/** The text with everything that must not change blanked out. */
function protectedView(text: string): string {
  const view = new View(text);
  view.blank(0, frontmatterLength(text));
  blankFences(view);
  blankInlineCode(view);
  blankPaired(view, "%%", "%%");
  blankPaired(view, "<!--", "-->");
  blankPaired(view, "$$", "$$");
  // Links and embeds of every kind, reference definitions (not footnotes), URLs, HTML tags.
  blankLinks(view);
  blankAll(view, /^[ \t]*\[(?!\^)[^\]\n]+\]:.*$/gm);
  blankUrls(view);
  blankAll(view, /<\/?[A-Za-z][A-Za-z0-9-]*(?:\s[^<>\n]*)?\/?>/g);
  // Headings.
  blankAll(view, /^[ \t]{0,3}#{1,6}(?:[ \t].*)?$/gm);
  return view.text();
}

function referenceOf(mention: Mention): ScriptureRef {
  const reference: ScriptureRef = {
    book: mention.book,
    chapter: mention.chapter,
    startVerse: mention.startVerse,
    endVerse: mention.endVerse,
  };
  if (mention.endChapter !== undefined) reference.endChapter = mention.endChapter;
  return reference;
}

/** The book's name as written: the match up to its chapter number. */
function designationOf(matchText: string): string {
  return /^(?:[1-5]\\?\.?\s*)?[^\d]+/u.exec(matchText)?.[0] ?? matchText;
}

/** „6:2“ in „Am 5:10; 6:2“: chapter and verse with no book of their own. */
const BOOKLESS = /^\d{1,3}[^\p{L}:]*:/u;

/** Book names that are first names too. „1. Timotheus“ is no one's name, so the numbered ones are not here. */
const FIRST_NAMES = new Set([
  "amos", "daniel", "esra", "ester", "esther", "hiob", "jakobus", "joel", "johannes", "jona", "josua",
  "lukas", "markus", "matthäus", "micha", "rut", "ruth", "samuel", "timotheus", "titus",
]);

/**
 * Does the match read as a time rather than a reference? „Uhr“ behind it says so
 * outright. A first name with a clock's round minutes says so nearly as loud:
 * „Treffen mit Markus 9:30“. „Johannes 3:16“ keeps its link; a real „Markus 9:30“
 * stays a mention and is linked by hand.
 */
function readsAsTime(markdown: string, mention: Mention): boolean {
  const clock = /(?:^|\D)(\d{1,2}):(\d{2})$/u.exec(mention.matchText);
  if (!clock) return false;
  const hour = Number(clock[1]);
  const minutes = Number(clock[2]);
  if (hour > 23 || minutes > 59) return false;
  const after = markdown.slice(mention.offset + mention.matchText.length, mention.offset + mention.matchText.length + 20);
  if (/^[ \t\u00a0\u2009\u202f]*Uhr\b/.test(after)) return true;
  if (BOOKLESS.test(mention.matchText)) return false;
  const name = designationOf(mention.matchText).normalize("NFC").replace(/[.\s]+$/, "").toLowerCase();
  return minutes % 5 === 0 && FIRST_NAMES.has(name);
}

/** Every reference that would be turned into a link, in reading order. */
export function planWikiLinkConversion(markdown: string): LinkConversion[] {
  if (!markdown) return [];
  const view = protectedView(markdown);
  const conversions: LinkConversion[] = [];
  let ambiguous = false;
  for (const mention of findMentions(view)) {
    // Links were blanked, so only running text is left — this is a safeguard.
    if (mention.form !== "plain") continue;
    // A continuation has no book of its own: what holds for an ambiguous book in front holds for it.
    // `readsAsTime` applies per mention only so e.g. „Markus 9:30; 10:12“ does not drop „10:12“.
    if (!BOOKLESS.test(mention.matchText)) ambiguous = isAmbiguousForm(designationOf(mention.matchText));
    if (ambiguous || readsAsTime(markdown, mention)) continue;
    const original = markdown.slice(mention.offset, mention.offset + mention.matchText.length);
    let replacement = buildLink(referenceOf(mention));
    if (isTableRow(markdown, mention.offset)) replacement = replacement.replace("|", "\\|");
    conversions.push({ offset: mention.offset, original, replacement, line: mention.line });
  }
  return conversions;
}

/**
 * The text with every reference in running text turned into a wiki link.
 *
 * Computed afresh from the text passed in — the vault pass calls it again on
 * the file's current wording when it writes.
 */
export function convertMentionsToWikiLinks(markdown: string): {
  updated: string;
  replacements: number;
  conversions: LinkConversion[];
} {
  const conversions = planWikiLinkConversion(markdown);
  let updated = markdown;
  // From the back, so the positions in front stay valid.
  for (const change of [...conversions].reverse()) {
    updated =
      updated.slice(0, change.offset) + change.replacement + updated.slice(change.offset + change.original.length);
  }
  return { updated, replacements: conversions.length, conversions };
}
