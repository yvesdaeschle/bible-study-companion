import type { ScriptureRef } from "./types";
import { formatRef, parseReference } from "./referenceParser";

/**
 * Resolves a wiki-link target to a scripture reference.
 * Supports bare references ("1. Mose 49#14"), short names ("1Mo 49:14") and
 * both relative and absolute paths ("01 1. Mose/1. Mose 49.md#14").
 */
export function parseBibleLink(linktext: string): ScriptureRef | null {
  if (!linktext || !linktext.trim()) return null;
  const bereinigt = linktext.trim();

  // Skip bare anchors (#anchor) with no target file
  if (bereinigt.startsWith("#")) return null;

  // Split into path part and anchor part
  const [pfadTeil, anchor] = bereinigt.split("#");
  const fileName = pfadTeil.split("/").pop()?.replace(/\.md$/i, "")?.trim() ?? pfadTeil.trim();

  // Attempt 1: filename plus anchor (e.g. "1. Mose 49#14" or "01 1. Mose/1. Mose 49.md#14")
  if (anchor) {
    const withAnchor = parseReference(`${fileName}#${anchor}`);
    if (withAnchor) return withAnchor;
  }

  // Attempt 2: filename as a chapter (e.g. "1. Mose 49" or "Epheser 4")
  const withoutAnchor = parseReference(fileName);
  if (withoutAnchor) return withoutAnchor;

  // Attempt 3: a direct reference (e.g. "1Mo 49:14")
  return parseReference(bereinigt);
}

/**
 * Scans Markdown text for scripture wiki links without a pipe alias and adds
 * the short name (e.g. `[[1. Mose 49#14]]` -> `[[1. Mose 49#14|1Mo 49:14]]`).
 *
 * Protects code blocks and inline code from changes. Leaves embeds
 * (`![[...]]`) and links that already have a pipe untouched.
 */
export function addPipesToMarkdown(markdown: string): { updated: string; replacements: number } {
  if (!markdown) return { updated: "", replacements: 0 };

  let replacements = 0;

  // 1. Temporarily protect code blocks and inline code
  const codeBlocks: string[] = [];
  const placeholder = (idx: number) => `\u0000BSC_CODE_${idx}\u0000`;

  // Fenced code blocks: ```...``` or ~~~...~~~
  let text = markdown.replace(/(```[\s\S]*?```|~~~[\s\S]*?~~~)/g, (match) => {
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
  text = text.replace(/(?<!\!)\[\[([^\[\]\|\n]+)\]\]/g, (wholeMatch, content: string) => {
    const target = content.trim();
    const ref = parseBibleLink(target);
    if (!ref) return wholeMatch;

    const shortLabel = formatRef(ref, true);
    // If the target already matches the short name exactly, change nothing
    if (target === shortLabel) return wholeMatch;

    replacements++;
    return `[[${target}|${shortLabel}]]`;
  });

  // 3. Codeblöcke wiederherstellen
  text = text.replace(/\u0000BSC_CODE_(\d+)\u0000/g, (_, idxStr) => {
    const idx = Number(idxStr);
    return codeBlocks[idx] ?? "";
  });

  return { updated: text, replacements };
}
