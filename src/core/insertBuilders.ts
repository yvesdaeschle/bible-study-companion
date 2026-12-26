import type { ScriptureRef } from "./types";
import { formatRef } from "./referenceParser";
import { chapterAnchor } from "./pathResolver";

/**
 * Builds the text snippets the quick-insert modal writes into a note.
 *
 * Three forms, three purposes:
 *
 *   link    [[1. Mose 49#14|1Mo 49:14, 15]]
 *   embed   ![[1. Mose 49#14-15]]
 *   quote   > [!quote] 1. Mose 49:14, 15
 *
 * The link always anchors on the *first verse*, even when it displays a range.
 * Only then does Obsidian's own navigation land in the right place — there is
 * no heading „14-15“ in the chapter file.
 */

export interface QuoteVerse {
  number: number;
  text: string;
  /** The chapter, when the quote runs across chapters; its first verse is then numbered „50:1“. */
  chapter?: number;
}

/**
 * Anchor for wiki links: chapter file plus first verse.
 *
 * The file part comes from `chapterAnchor` and not from `${name} ${chapter}`:
 * for a single-chapter book the file is called `Obadja.md`, and an
 * `[[Obadja 1#5]]` would not find it.
 */
export function anchorFor(ref: ScriptureRef): string {
  return `${chapterAnchor(ref.book, ref.chapter)}#${ref.startVerse ?? 1}`;
}

/**
 * Wiki link with the short form as display text.
 *
 * For a whole chapter the anchor is omitted.
 */
export function buildLink(ref: ScriptureRef): string {
  if (ref.startVerse === null) {
    return `[[${chapterAnchor(ref.book, ref.chapter)}|${formatRef(ref, true)}]]`;
  }
  return `[[${anchorFor(ref)}|${formatRef(ref, true)}]]`;
}

/**
 * The embed the post-processor turns into a scripture card.
 *
 * The range is written out here — unlike in the link, because the plugin reads
 * this form itself.
 */
export function buildEmbed(ref: ScriptureRef): string {
  if (ref.startVerse === null) return `![[${chapterAnchor(ref.book, ref.chapter)}]]`;

  if (ref.ranges && ref.ranges.length > 1) {
    const list = ref.ranges
      .map((r) => (r.start === r.end ? String(r.start) : `${r.start}-${r.end}`))
      .join(", ");
    return `![[${chapterAnchor(ref.book, ref.chapter)}#${list}]]`;
  }

  const end = ref.endVerse ?? ref.startVerse;
  if (ref.endChapter !== undefined && ref.endChapter > ref.chapter) {
    // Across chapters the end names its chapter: `![[1. Mose 49#33-50:2]]`.
    return `![[${chapterAnchor(ref.book, ref.chapter)}#${ref.startVerse}-${ref.endChapter}:${end}]]`;
  }
  const area = end > ref.startVerse ? `${ref.startVerse}-${end}` : `${ref.startVerse}`;
  return `![[${chapterAnchor(ref.book, ref.chapter)}#${area}]]`;
}

/**
 * Quote block with a source line.
 *
 * With several verses each one is prefixed with its number; for a single verse
 * that would be noise, since the source line sits above it anyway.
 */
export function buildQuote(
  ref: ScriptureRef,
  verses: QuoteVerse[],
): string {
  const lines = [`> [!quote] ${formatRef(ref)}`];

  if (verses.length === 0) {
    lines.push(">");
    return lines.join("\n");
  }

  let previousChapter = verses[0].chapter;
  for (const verse of verses) {
    const enters = verse.chapter !== undefined && verse.chapter !== previousChapter;
    previousChapter = verse.chapter;
    const number = enters ? `${verse.chapter}:${verse.number}` : `${verse.number}`;
    const content = verses.length > 1 ? `**${number}** ${verse.text}` : verse.text;
    // Multi-line verses stay multi-line, every line inside the quote block.
    for (const line of content.replace(/\r\n?/g, "\n").split("\n")) lines.push(`> ${line}`);
  }

  return lines.join("\n");
}
