/**
 * Code in a note — fenced blocks and inline code — blanked out, position for
 * position. Code is where syntax is written down: a reference inside it is an
 * example, not a mention. The mention search and the wiki-link conversion both
 * leave it alone, so a reference in code counts nowhere.
 */

/**
 * What stands in for protected text: no letter, digit or space, so nothing on
 * either side can join up with it into a reference — „Joh [[x]] 3:16“ must not
 * become „Joh 3:16“. Line breaks stay, so every position and line number
 * stays where it was.
 */
const FILLER = "\u0001";

/** The text as a mutable array of UTF-16 units — the indices `RegExp` reports. */
export class View {
  private readonly units: string[];
  constructor(text: string) {
    this.units = text.split("");
  }
  blank(from: number, to: number): void {
    for (let i = from; i < to && i < this.units.length; i++) {
      if (this.units[i] !== "\n") this.units[i] = FILLER;
    }
  }
  text(): string {
    return this.units.join("");
  }
}

/** Everything matched by `pattern`, blanked. */
export function blankAll(view: View, pattern: RegExp): void {
  pattern.lastIndex = 0;
  for (const match of view.text().matchAll(pattern)) {
    const from = match.index ?? 0;
    view.blank(from, from + match[0].length);
  }
}

/** Blanks paired delimiter spans (e.g. `<!-- ... -->`, `%% ... %%`, `$$ ... $$`), leaving unclosed openers alone. */
export function blankPaired(view: View, open: string, close: string): void {
  const text = view.text();
  if (!text.includes(open)) return;
  let start = text.indexOf(open);
  while (start !== -1) {
    const end = text.indexOf(close, start + open.length);
    if (end === -1) break;
    view.blank(start, end + close.length);
    start = text.indexOf(open, end + close.length);
  }
}

function isEscaped(text: string, index: number): boolean {
  let backslashes = 0;
  for (let i = index - 1; i >= 0 && text[i] === "\\"; i--) backslashes++;
  return backslashes % 2 === 1;
}

function countQuoteDepth(prefix: string): number {
  let depth = 0;
  for (let i = 0; i < prefix.length; i++) {
    if (prefix[i] === ">") depth++;
  }
  return depth;
}

/**
 * Fenced code blocks, line by line: a fence of three or more backticks or
 * tildes opens, a fence of the same character at least as long closes. An
 * unclosed fence runs to the end, as Obsidian renders it. Fences inside a
 * quote or a list (`> ```…`) count too; leaving the quote closes the fence.
 */
export function blankFences(view: View): void {
  const text = view.text();
  let open: { char: string; length: number; from: number; quoteDepth: number } | null = null;
  let position = 0;
  for (const line of text.split("\n")) {
    const quotePrefix = /^[ \t>]*/.exec(line)?.[0] ?? "";
    const lineQuoteDepth = countQuoteDepth(quotePrefix);
    if (open !== null && lineQuoteDepth < open.quoteDepth) {
      view.blank(open.from, position);
      open = null;
    }

    if (open === null) {
      const openFence = /^[ \t>]*(?:(?:[-*+] |\d+[.)] )[ \t]*)?(`{3,}|~{3,})([^\n]*)$/.exec(line);
      // Per CommonMark, a backtick fence cannot contain backticks in its info string.
      if (openFence && !(openFence[1][0] === "`" && openFence[2].includes("`"))) {
        open = { char: openFence[1][0], length: openFence[1].length, from: position, quoteDepth: lineQuoteDepth };
      }
    } else if (lineQuoteDepth === open.quoteDepth) {
      // Closing fence cannot introduce list prefixes or extra blockquote depth.
      const closeFence = /^[ \t>]*(`{3,}|~{3,})[ \t\r]*$/.exec(line);
      if (closeFence && closeFence[1][0] === open.char && closeFence[1].length >= open.length) {
        view.blank(open.from, position + line.length);
        open = null;
      }
    }
    position += line.length + 1;
  }
  if (open !== null) view.blank(open.from, text.length);
}

/**
 * Inline code: a run of backticks up to the next run of the same length, on
 * one line — the same pairing `embedScanner` uses. Escaped opening backticks
 * (`\``) do not open a span. A span whose content `keep` accepts stays as it is.
 */
export function blankInlineCode(view: View, keep?: (content: string) => boolean): void {
  let position = 0;
  for (const line of view.text().split("\n")) {
    const runs = [...line.matchAll(/`+/g)].map((m) => [m.index ?? 0, m[0].length] as const);
    for (let i = 0; i < runs.length; i++) {
      const [start, length] = runs[i];
      if (isEscaped(line, start)) continue;
      for (let j = i + 1; j < runs.length; j++) {
        if (runs[j][1] !== length) continue;
        if (!keep?.(line.slice(start + length, runs[j][0]))) {
          view.blank(position + start, position + runs[j][0] + length);
        }
        i = j;
        break;
      }
    }
    position += line.length + 1;
  }
}

/**
 * The text with its code blanked; same length, line breaks kept. `keepInline`
 * may spare an inline code span by its content (the mention search spares a
 * span that holds nothing but a reference).
 */
export function withoutCode(text: string, keepInline?: (content: string) => boolean): string {
  if (!text.includes("`") && !text.includes("~~~")) return text;
  const view = new View(text);
  blankFences(view);
  blankInlineCode(view, keepInline);
  return view.text();
}
