import type { ScriptureRef } from "./types";
import { parseEmbedTarget } from "./embedParser";
import { blankInlineCode, blankPaired, View } from "./codeSpans";

/**
 * Finds Bible embeds in a document's text.
 *
 * Needed by the live preview: there is no rendered DOM there to search for
 * `.internal-embed` — the editor works on the source. What counts as a match
 * is still `embedParser`'s decision; this is only about the positions in the
 * text.
 *
 * Deliberately in the core and not in the CodeMirror plugin: recognising is a
 * decision, decorating is only a motion.
 */

interface EmbedHit {
  ref: ScriptureRef;
  /** Index of the `!` in `![[…]]`. */
  from: number;
  /** Index just past the closing `]]`. */
  to: number;
  /** The text between the brackets, without `![[` and `]]`. */
  target: string;
}

/**
 * Does this line open or close a fenced code block?
 *
 * Returns the new state: the fence (``` or ~~~) of a fence just opened, or
 * `null` for "outside". The live preview walks the document line by line and
 * needs the state carried along — a fence spans lines, an embed never does.
 *
 * Per CommonMark: indented by at most three spaces, at least three identical
 * characters. A fence only closes when it consists of the same character, is
 * at least as long, and nothing else stands on the line.
 */
export function fenceToggle(lineText: string, openFence: string | null): string | null {
  if (openFence === null) {
    // Non-overlapping quote prefix avoids exponential backtracking on repeated `>`.
    const match = /^(?: {0,3}>[ \t]*)*(?: {0,3}(?:[-*+] |\d+[.)] )[ \t]*)? {0,3}(`{3,}|~{3,})([^\n]*)$/.exec(lineText);
    if (!match) return null;
    const fence = match[1];
    const rest = match[2];
    // A backtick fence may carry no backticks in its info string.
    if (fence[0] === "`" && rest.includes("`")) return null;
    return fence;
  }

  // Closing fence cannot introduce list prefixes.
  const closeMatch = /^(?: {0,3}>[ \t]*)* {0,3}(`{3,}|~{3,})[ \t\r]*$/.exec(lineText);
  if (!closeMatch) return openFence;
  const fence = closeMatch[1];
  const closes = fence[0] === openFence[0] && fence.length >= openFence.length;
  return closes ? null : openFence;
}

/**
 * Blanks paired HTML comments (`<!-- ... -->`), Obsidian comments (`%% ... %%`)
 * and display math (`$$ ... $$`), preserving length and line breaks. Unclosed
 * openers are left untouched so e.g. `# 100%%` does not swallow the document.
 */
export function blankCommentsAndMath(text: string): string {
  if (!text.includes("<!--") && !text.includes("%%") && !text.includes("$$")) return text;
  const view = new View(text);
  blankPaired(view, "<!--", "-->");
  blankPaired(view, "%%", "%%");
  blankPaired(view, "$$", "$$");
  return view.text();
}

function isEscaped(text: string, index: number): boolean {
  let backslashes = 0;
  for (let i = index - 1; i >= 0 && text[i] === "\\"; i--) backslashes++;
  return backslashes % 2 === 1;
}

/**
 * Embeds the plugin renders itself.
 *
 * A leading exclamation mark is mandatory — an ordinary `[[…]]` is a reference
 * and stays one. Without a verse (`![[1. Mose 49]]`) it likewise stays
 * Obsidian's own embed.
 *
 * **And what sits in code is not an embed but an example.** The live preview
 * walked the document line by line and knew no context: a
 * `![[1. Mose 49#14-15]]` inside a fenced block or in backticks was replaced
 * by the card, in the fenced case in the middle of the fence. Reading view
 * showed the source at the same spot, because the post-processor finds no
 * `.internal-embed` inside a rendered `<code>` — the same note looked
 * different in the two views. It hit precisely the person who writes down in
 * their vault what the syntax is.
 */
export function findScriptureEmbeds(text: string): EmbedHit[] {
  const hits: EmbedHit[] = [];
  if (!text || !text.includes("![[")) return hits;

  const view = new View(text);
  blankInlineCode(view);
  blankPaired(view, "<!--", "-->");
  blankPaired(view, "%%", "%%");
  blankPaired(view, "$$", "$$");
  const masked = view.text();

  const pattern = /!\[\[([^\]\n]+)\]\]/g;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(masked)) !== null) {
    const from = match.index;
    if (isEscaped(text, from)) continue;
    const ref = parseEmbedTarget(match[1]);
    if (!ref) continue;
    hits.push({
      ref,
      from: from,
      to: from + match[0].length,
      target: match[1],
    });
  }

  return hits;
}

/**
 * Does the range overlap one of the selections?
 *
 * The live preview shows the source again as soon as the cursor sits inside an
 * embed — otherwise it could not be edited. A cursor immediately before or
 * after counts too, so the embed can be reached with the arrow keys.
 */
export function touchesSelection(
  from: number,
  to: number,
  selections: readonly { from: number; to: number }[],
): boolean {
  return selections.some((a) => a.to >= from - 1 && a.from <= to + 1);
}

/**
 * Does the range overlap one of the selections, without the ±1 tolerance?
 *
 * `touchesSelection`'s ±1 padding lets the embed be reached with the arrow
 * keys, but only matches Obsidian's own behaviour where the cursor sits
 * strictly within the embed — that is where Obsidian, too, shows source and
 * places its zero-width widget behind it (see `cardBehindSource`). One
 * character outside that (the padding-only zone `touchesSelection` adds),
 * Obsidian shows no source at all; it draws its normal full embed instead,
 * exactly as when unfocused. Measured live in Obsidian 1.13.7: at that
 * position Obsidian's own "nicht gefunden" embed appeared, not source text.
 * Callers use this to pick which of the two decoration paths applies —
 * `cardBehindSource`'s (source visible, card behind it) only where this is
 * `true`, the normal full-replacement path otherwise.
 */
export function strictlyTouches(
  from: number,
  to: number,
  selections: readonly { from: number; to: number }[],
): boolean {
  return selections.some((a) => a.to >= from && a.from <= to);
}

/**
 * Is the embed the only content on its line?
 *
 * That decides whether the card appears as a block or inline in the paragraph
 * — a decision, not a motion, and hence here and not in the CodeMirror plugin.
 * `hit.from` and `hit.to` are positions *within* this line; an embed cannot
 * span lines.
 */
export function aloneOnLine(lineText: string, hit: EmbedHit): boolean {
  return lineText.trim() === lineText.slice(hit.from, hit.to).trim();
}

/** Where the card is drawn while an embed's source is being edited. */
interface CardSpot {
  /** Positions within the line; `lineText.length` is the line break. */
  from: number;
  to: number;
  block: boolean;
}

/**
 * Where the card goes while the editor shows an embed's source.
 *
 * Obsidian then draws its own embed right behind the source as a zero-width
 * widget — for a verse range „nicht gefunden“. Only a replacement that spans
 * that spot hides it, and there is no zero-width way to do so. So the card
 * takes over what directly follows:
 *
 *   - the line break, as a block below the line, when the embed ends its line
 *     (alone on it, or after text);
 *   - otherwise the next character, inline. That character is hidden while
 *     the source is open — usually a space. An emoji is two UTF-16 units and
 *     is taken whole; half of one would draw as a broken glyph.
 *
 * `null` where nothing may be taken: the very last line has no line break,
 * and a second embed starting directly behind would be cut into.
 */
export function cardBehindSource(lineText: string, hit: EmbedHit, lastLine: boolean): CardSpot | null {
  const endsLine = aloneOnLine(lineText, hit) || hit.to === lineText.length;
  if (endsLine) {
    return lastLine ? null : { from: lineText.length, to: lineText.length + 1, block: true };
  }
  if (lineText.startsWith("![[", hit.to)) return null;
  const width = (lineText.codePointAt(hit.to) ?? 0) > 0xffff ? 2 : 1;
  return { from: hit.to, to: hit.to + width, block: false };
}
