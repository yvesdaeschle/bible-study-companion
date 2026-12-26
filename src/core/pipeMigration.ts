import type { ScriptureRef } from "./types";
import { formatRef, parseReference } from "./referenceParser";
import { compareEnds } from "./refRange";
import { blankFences, blankInlineCode, blankPaired, View } from "./codeSpans";
import { frontmatterLength } from "./snippetExtractor";
import { isTableRow } from "./tableRow";

/**
 * Resolves a wiki-link target to a scripture reference.
 * Supports bare references ("1. Mose 49#14"), short names ("1Mo 49:14") and
 * both relative and absolute paths ("01 1. Mose/1. Mose 49.md#14").
 */
export function parseBibleLink(linktext: string): ScriptureRef | null {
  if (!linktext || !linktext.trim()) return null;
  let normalized = linktext.trim();

  // Strip optional Markdown link title (e.g. `target "Title"` or `<target> 'Title'`)
  normalized = normalized.replace(/\s+["'][^"']*["']$/, "").trim();

  // Strip Markdown link angle brackets <...> if present
  if (normalized.startsWith("<") && normalized.endsWith(">")) {
    normalized = normalized.slice(1, -1).trim();
  }
  // URL-decode if percent-encoded
  try {
    normalized = decodeURIComponent(normalized);
  } catch {
    // ignore malformed encoding
  }

  // Skip bare anchors (#anchor) with no target file
  if (normalized.startsWith("#")) return null;

  // Split into path part and anchor part
  const [pathPart, anchor] = normalized.split("#");
  const fileName = pathPart.split("/").pop()?.replace(/\.md$/i, "")?.trim() ?? pathPart.trim();

  // Attempt 1: filename plus anchor (e.g. "1. Mose 49#14" or "01 1. Mose/1. Mose 49.md#14")
  if (anchor) {
    const withAnchor = parseReference(`${fileName}#${anchor}`);
    if (withAnchor) return withAnchor;
  }

  // Attempt 2: filename as a chapter (e.g. "1. Mose 49" or "Epheser 4")
  const withoutAnchor = parseReference(fileName);
  if (withoutAnchor) return withoutAnchor;

  // Attempt 3: a direct reference (e.g. "1Mo 49:14")
  return parseReference(normalized);
}

/**
 * Scans Markdown text for scripture links without a short-name label and adds
 * one (e.g. `[[1. Mose 49#14]]` -> `[[1. Mose 49#14|1Mo 49:14]]`).
 *
 * Protects the frontmatter, code blocks and inline code from changes: property
 * values such as `verse` are data the plugin and other tools read back, and a
 * changed link there would break them. Leaves embeds (`![[...]]`) and links that already
 * have a pipe untouched. Markdown links are only changed when their current
 * label is itself a matching scripture reference. Links inside
 * `==highlights==` are migrated like any other; the alias sits inside the
 * link, so the highlight markers stay intact. In a table row the pipe is written
 * `\|`, or it would end the cell.
 */
export function addPipesToMarkdown(markdown: string): { updated: string; replacements: number } {
  if (!markdown) return { updated: "", replacements: 0 };

  let replacements = 0;

  // 1. Build a same-length mask hiding frontmatter, code, comments and display math.
  const view = new View(markdown);
  view.blank(0, frontmatterLength(markdown));
  blankFences(view);
  blankInlineCode(view);
  blankPaired(view, "<!--", "-->");
  blankPaired(view, "%%", "%%");
  blankPaired(view, "$$", "$$");
  const mask = view.text();

  const edits: { from: number; to: number; replacement: string }[] = [];

  // 2. Find wiki links without a pipe: [[target]] but NOT ![[target]]
  for (const match of mask.matchAll(/\[\[([^[\]|\n]+)\]\]/g)) {
    const offset = match.index ?? 0;
    if (offset > 0 && mask[offset - 1] === "!") continue;
    const wholeMatch = match[0];
    const content = match[1];
    const target = content.trim();
    const ref = parseBibleLink(target);
    if (!ref) continue;
    // An anchor that names no verse points at a heading or block: leave it alone.
    if (target.includes("#") && ref.startVerse === null) continue;

    const shortLabel = formatRef(ref, true);
    // If the target already matches the short name exactly, change nothing
    if (target === shortLabel) continue;

    edits.push({
      from: offset,
      to: offset + wholeMatch.length,
      replacement: `[[${target}${isTableRow(markdown, offset) ? "\\|" : "|"}${shortLabel}]]`,
    });
  }

  // 3. Markdown links already have a label rather than a pipe alias. Shorten
  // only labels that identify the same passage as the destination.
  for (const match of mask.matchAll(/\[([^[\]\n]+?)\]\(([^)\n]+?)\)/g)) {
    const offset = match.index ?? 0;
    if (offset > 0 && mask[offset - 1] === "!") continue;
    const wholeMatch = match[0];
    const label = match[1];
    const target = match[2];
    const trimmedTarget = target.trim();
    const targetRef = parseBibleLink(trimmedTarget);
    const labelRef = parseReference(label.trim());
    if (trimmedTarget.includes("#") && targetRef?.startVerse === null) continue;
    if (
      !targetRef ||
      !labelRef ||
      targetRef.book.number !== labelRef.book.number ||
      targetRef.chapter !== labelRef.chapter ||
      targetRef.startVerse !== labelRef.startVerse
    ) {
      continue;
    }

    let ref = targetRef;
    if (targetRef.startVerse !== null) {
      if (labelRef.startVerse === null) continue;
      // Chapter-aware: a label may run into the next chapter („1Mo 49:33-50:2“).
      const order = compareEnds(labelRef, targetRef);
      if (order < 0) continue;
      if (order > 0) {
        ref = { ...targetRef, endVerse: labelRef.endVerse ?? labelRef.startVerse };
        if (labelRef.endChapter !== undefined) ref.endChapter = labelRef.endChapter;
      }
    }

    const shortLabel = formatRef(ref, true);
    if (shortLabel === label.trim()) continue;
    edits.push({
      from: offset,
      to: offset + wholeMatch.length,
      replacement: `[${shortLabel}](${target})`,
    });
  }

  // 4. Apply replacements from back to front so offsets stay valid.
  edits.sort((a, b) => b.from - a.from);
  let text = markdown;
  let lastFrom = markdown.length;
  for (const edit of edits) {
    if (edit.to > lastFrom) continue;
    text = text.slice(0, edit.from) + edit.replacement + text.slice(edit.to);
    lastFrom = edit.from;
    replacements++;
  }

  return { updated: text, replacements };
}

/** `3557` → `"3 557"` with a narrow no-break space, as in German typesetting. */
export function groupDigits(n: number): string {
  const [intPart, fracPart] = String(n).split(".");
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return fracPart === undefined ? grouped : `${grouped}.${fracPart}`;
}
