import type { ScriptureRef } from "./types";
import { formatRef, parseReference } from "./referenceParser";
import { chapterAnchor } from "./pathResolver";
import { zitiere } from "./yaml";

/**
 * Naming of the verse notes in Notes/Bibelstudium/.
 *
 * The filename always starts with the scripture reference and carries the
 * title behind it — either the highlighted excerpt or the whole verse:
 *
 *     1Mo 49-14 ein Esel mit starken Knochen.md
 *     1Mo 49-14 Ịssachar ist ein Esel mit starken Knochen, der sich….md
 *
 * The prefix always stays complete; only the title part is truncated —
 * otherwise the name would lose precisely what makes it unambiguous.
 */

/** Characters not allowed in Obsidian filenames. */
const INVALID = /[[\]#^|/\\:*?"<>]/g;

export const DEFAULT_TITLE_MAX_LENGTH = 60;

/**
 * Scripture prefix, e.g. "1Mo 49-14".
 *
 * Deliberately built by hand rather than derived from `formatRef`: `formatRef`
 * follows the publications' style and writes a single-chapter book as „Ob 5“
 * without a chapter number. For a filename that is the wrong rule —
 * `parseNoteFileName` expects „book chapter-verse“ and would no longer find
 * the reference. Display and filename are two different things.
 */
export function notePrefix(ref: ScriptureRef): string {
  return `${ref.book.shortName} ${ref.chapter}-${ref.startVerse ?? 1}`;
}

/**
 * Truncates a title at a word boundary.
 *
 * A single over-long word is cut hard — otherwise the title would end up empty
 * and the filename would consist of nothing but the prefix.
 */
export function shortenTitle(title: string, maxLength = DEFAULT_TITLE_MAX_LENGTH): string {
  const clean = title.replace(INVALID, " ").replace(/\s+/g, " ").trim();
  if (clean.length <= maxLength) return clean;

  const section = clean.slice(0, maxLength);
  const anWortgrenze = section.replace(/\s+\S*$/, "").trim();
  // Only truncate at a word boundary if something meaningful survives it.
  const selected = anWortgrenze.length > maxLength * 0.5 ? anWortgrenze : section.trim();
  return `${selected}…`;
}

/**
 * Builds a verse note's filename.
 *
 * `title` is the highlighted excerpt, or the verse text when the note was
 * created without a highlight.
 */
export function noteFileName(
  ref: ScriptureRef,
  title: string,
  maxLength = DEFAULT_TITLE_MAX_LENGTH,
): string {
  const prefix = notePrefix(ref);
  const truncated = shortenTitle(title, maxLength);
  return truncated ? `${prefix} ${truncated}.md` : `${prefix}.md`;
}

/**
 * Finds a filename that is still free.
 *
 * If the name already exists, " (2)", " (3)" … is appended — the same style
 * Obsidian itself uses when duplicating.
 */
export function uniqueNoteFileName(
  ref: ScriptureRef,
  title: string,
  existiert: (fileName: string) => boolean,
  maxLength = DEFAULT_TITLE_MAX_LENGTH,
): string {
  const basis = noteFileName(ref, title, maxLength);
  if (!existiert(basis)) return basis;

  const withoutExtension = basis.slice(0, -3);
  for (let n = 2; n < 1000; n++) {
    const kandidat = `${withoutExtension} (${n}).md`;
    if (!existiert(kandidat)) return kandidat;
  }
  // Practically unreachable; better a timestamp than an endless loop.
  return `${withoutExtension} (${Date.now()}).md`;
}

/**
 * Initial content of a new verse note.
 *
 * The frontmatter stays deliberately narrow: the verse assignment, plus the
 * highlight's wording only when the note came from a highlight.
 */
export function noteTemplate(
  ref: ScriptureRef,
  _verseText: string,
  _translation: string,
  highlight?: string,
): string {
  // Via `chapterAnchor`, so that for a single-chapter book the reference hits
  // the file that actually exists: `[[Obadja#5]]`, not `[[Obadja 1#5]]`.
  const anchor = `[[${chapterAnchor(ref.book, ref.chapter)}#${ref.startVerse ?? 1}|${formatRef(ref, true)}]]`;

  // Both values through the same rule as the media index. Before, only the
  // quote was escaped here — a backslash or a line break in the highlighted
  // excerpt would have taken the new note's frontmatter apart.
  const lines = ["---", `verse: ${zitiere(anchor)}`];
  if (highlight) lines.push(`highlight: ${zitiere(highlight)}`);
  lines.push("---", "");

  return lines.join("\n");
}

/**
 * Reads the scripture reference back out of a filename.
 *
 * The inverse of `noteFileName`. Needed for notes without frontmatter — ones
 * made by hand, say, or by a predecessor plugin. The name carries the
 * reference visibly, so it should be read rather than the note being treated
 * as a mere mention.
 *
 *     "1Mo 49-14 ein Esel mit starken Knochen"  →  1. Mose 49:14
 *     "1Ch 7-4 Notiz"                           →  1. Chronika 7:4
 */
export function parseNoteFileName(fileName: string): ScriptureRef | null {
  const withoutExtension = fileName.replace(/\.md$/i, "");
  // Book part, chapter, hyphen, verse — everything after that is the title.
  const match = /^\s*((?:\d\s*\.?\s*)?[^\d]+?)\s*(\d+)\s*-\s*(\d+)(?:\s|$)/.exec(withoutExtension);
  if (!match) return null;

  return parseReference(`${match[1]} ${match[2]}:${match[3]}`);
}
