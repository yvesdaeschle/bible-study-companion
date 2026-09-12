import type { HighlightColor, HighlightSegment } from "./types";

/**
 * Reads and writes text highlights in the format `==🔴 Text==`.
 *
 * This is the only place in the plugin that knows the highlight format. Should
 * Obsidian one day ship native colour highlights, it gets swapped here and the
 * migration command is run over Resources/Bibel/ — reader, menus and study
 * pane stay untouched.
 *
 * Two things here are not negotiable:
 *
 * 1. Every expression carries the `u` flag and the emoji are written as code
 *    points. Without `u`, JavaScript treats an emoji as two separate
 *    surrogates; a character class then matches one half and destroys the
 *    character on write-back. That is exactly what happened in the prototype.
 *
 * 2. A `==Text==` without an emoji stays without one when serialised. The
 *    vault already contains hand-made highlights, and a read must not silently
 *    rewrite them.
 */

export const COLOR_EMOJI: Record<HighlightColor, string> = {
  gelb: "\u{1F7E1}", // 🟡
  gruen: "\u{1F7E2}", // 🟢
  blau: "\u{1F535}", // 🔵
  lila: "\u{1F7E3}", // 🟣
  orange: "\u{1F7E0}", // 🟠
  rot: "\u{1F534}", // 🔴
};

const EMOJI_TO_COLOR = new Map<string, HighlightColor>(
  (Object.entries(COLOR_EMOJI) as [HighlightColor, string][]).map(([color, emoji]) => [
    emoji,
    color,
  ]),
);

/** Colour for a highlight with no emoji of its own — how legacy ones read. */
export const FALLBACK_COLOR: HighlightColor = "gelb";

/** One highlight pair. Read lazily so that `a==b==c==d` splits cleanly. */
const HIGHLIGHT = /==([\s\S]*?)==/gu;

/** Leading colour emoji plus any spaces after it. */
const LEADING_EMOJI = new RegExp(
  `^(${Object.values(COLOR_EMOJI).join("|")})[ \\t]*`,
  "u",
);

/**
 * Splits verse text into highlighted and unhighlighted segments.
 *
 * Unhighlighted text gets no `color`. A highlight without an emoji gets
 * `color: "gelb"` and `implicitColor: true`.
 */
export function parse(markdown: string): HighlightSegment[] {
  const segments: HighlightSegment[] = [];
  if (!markdown) return segments;

  HIGHLIGHT.lastIndex = 0;
  let zuletzt = 0;
  let match: RegExpExecArray | null;

  while ((match = HIGHLIGHT.exec(markdown)) !== null) {
    if (match.index > zuletzt) {
      segments.push({ text: markdown.slice(zuletzt, match.index) });
    }

    const content = match[1];
    const emojiTreffer = LEADING_EMOJI.exec(content);

    if (emojiTreffer) {
      segments.push({
        text: content.slice(emojiTreffer[0].length),
        color: EMOJI_TO_COLOR.get(emojiTreffer[1]) ?? FALLBACK_COLOR,
      });
    } else {
      segments.push({ text: content, color: FALLBACK_COLOR, implicitColor: true });
    }

    zuletzt = HIGHLIGHT.lastIndex;
  }

  if (zuletzt < markdown.length) {
    segments.push({ text: markdown.slice(zuletzt) });
  }
  return segments;
}

/** Rebuilds Markdown from segments — what actually lands in the file. */
export function serialize(segments: HighlightSegment[]): string {
  return segments
    .map((segment) => {
      if (!segment.color) return segment.text;
      if (segment.implicitColor) return `==${segment.text}==`;
      return `==${COLOR_EMOJI[segment.color]} ${segment.text}==`;
    })
    .join("");
}

/**
 * Plain text with no markup at all.
 *
 * The basis for copying, quotes, embeds and the preview — none of those may
 * ever show a `==` or a colour emoji.
 */
export function plain(markdown: string): string {
  return parse(markdown)
    .map((segment) => segment.text)
    .join("");
}

/** Wraps text in a highlight of the requested colour. */
export function wrap(text: string, color: HighlightColor): string {
  return `==${COLOR_EMOJI[color]} ${text}==`;
}

/** Does the text contain a highlight at all? */
export function hasHighlight(markdown: string): boolean {
  return parse(markdown).some((segment) => segment.color !== undefined);
}
