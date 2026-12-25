import type { ScriptureRef } from "./types";
import { formatRef, parseReference } from "./referenceParser";
import { compareEnds } from "./refRange";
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

  // 1. Temporarily protect frontmatter, code blocks and inline code
  const codeBlocks: string[] = [];
  const placeholder = (idx: number) => `\u0000BSC_CODE_${idx}\u0000`;

  // Frontmatter: only at the very start, closed by a line of `---` alone
  let text = markdown.replace(/^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?=\r?\n|$)/, (match) => {
    const idx = codeBlocks.length;
    codeBlocks.push(match);
    return placeholder(idx);
  });

  // Fenced code blocks: ```...``` or ~~~...~~~
  text = text.replace(/(```[\s\S]*?```|~~~[\s\S]*?~~~)/g, (match) => {
    const idx = codeBlocks.length;
    codeBlocks.push(match);
    return placeholder(idx);
  });

  // Inline code: `...`
  text = text.replace(/(`[^`\n]+`)/g, (match) => {
    const idx = codeBlocks.length;
    codeBlocks.push(match);
    return placeholder(idx);
  });

  // 2. Find wiki links without a pipe: [[target]] but NOT ![[target]]
  text = text.replace(/(?<!\!)\[\[([^\[\]\|\n]+)\]\]/g, (wholeMatch, content: string, offset: number, whole: string) => {
    const target = content.trim();
    const ref = parseBibleLink(target);
    if (!ref) return wholeMatch;
    // An anchor that names no verse points at a heading or block: leave it alone.
    if (target.includes("#") && ref.startVerse === null) return wholeMatch;

    const shortLabel = formatRef(ref, true);
    // If the target already matches the short name exactly, change nothing
    if (target === shortLabel) return wholeMatch;

    replacements++;
    return `[[${target}${isTableRow(whole, offset) ? "\\|" : "|"}${shortLabel}]]`;
  });

  // Markdown links already have a label rather than a pipe alias. Shorten
  // only labels that identify the same passage as the destination.
  text = text.replace(
    /(?<!!)\[([^\]\n]+?)\]\(([^)\n]+?)\)/g,
    (wholeMatch, label: string, target: string) => {
      const targetRef = parseBibleLink(target.trim());
      const labelRef = parseReference(label.trim());
      if (
        !targetRef ||
        !labelRef ||
        targetRef.book.number !== labelRef.book.number ||
        targetRef.chapter !== labelRef.chapter ||
        targetRef.startVerse !== labelRef.startVerse
      ) {
        return wholeMatch;
      }

      let ref = targetRef;
      if (targetRef.startVerse !== null) {
        if (labelRef.startVerse === null) return wholeMatch;
        // Chapter-aware: a label may run into the next chapter („1Mo 49:33-50:2“).
        const order = compareEnds(labelRef, targetRef);
        if (order < 0) return wholeMatch;
        if (order > 0) {
          ref = { ...targetRef, endVerse: labelRef.endVerse ?? labelRef.startVerse };
          if (labelRef.endChapter !== undefined) ref.endChapter = labelRef.endChapter;
        }
      }

      const shortLabel = formatRef(ref, true);
      if (shortLabel === label.trim()) return wholeMatch;
      replacements++;
      return `[${shortLabel}](${target})`;
    },
  );

  // 4. Restore the code blocks
  text = text.replace(/\u0000BSC_CODE_(\d+)\u0000/g, (_, idxStr) => {
    const idx = Number(idxStr);
    return codeBlocks[idx] ?? "";
  });

  return { updated: text, replacements };
}

/** `3557` → `"3 557"` with a narrow no-break space, as in German typesetting. */
export function groupDigits(n: number): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}
