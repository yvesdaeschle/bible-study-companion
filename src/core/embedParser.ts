import type { ScriptureRef } from "./types";
import { parseReference } from "./referenceParser";

/**
 * Recognises Bible embeds.
 *
 * Obsidian cannot resolve a verse range in `![[…]]`: `![[1. Mose 49#14-15]]`
 * looks for a heading named „14-15“ and finds nothing. This file decides which
 * embeds the plugin renders itself instead.
 *
 * Every spelling that holds elsewhere is recognised:
 *
 *     ![[1. Mose 49#14-15]]   ![[1Mo 49:14-15]]
 *     ![[Matthäus 24#14]]     ![[Genesis 49#14-15]]
 *
 * An embed without a verse is deliberately not recognised. `![[1. Mose 49]]`
 * means the whole chapter — Obsidian should go on embedding that itself rather
 * than us building a card with fifty verses.
 */

/**
 * Reads an embed's target.
 *
 * `target` is the text between the brackets, i.e. without `![[` and `]]`.
 * Display text after the pipe is cut off.
 */
export function parseEmbedTarget(target: string): ScriptureRef | null {
  if (!target) return null;

  const withoutAlias = target.split("|")[0].trim();
  if (!withoutAlias) return null;

  const reference = parseReference(withoutAlias);
  // Without a verse it stays Obsidian's own embed.
  if (!reference || reference.startVerse === null) return null;

  return reference;
}

/** How many verses does the embed cover? */
export function embedVerseCount(ref: ScriptureRef): number {
  if (ref.startVerse === null) return 0;
  return (ref.endVerse ?? ref.startVerse) - ref.startVerse + 1;
}
