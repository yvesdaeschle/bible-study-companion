import { mediaKind } from "./mediaIndex";

/**
 * Finds media embedded in a note.
 *
 * A `![[bild.png]]` in a verse note should show up in the study pane without
 * also having to be entered into the media index — the user has already linked
 * it, after all.
 *
 * `[[bild.png]]` without the exclamation mark does not count: that is a
 * reference, not an embed.
 */

export interface NoteEmbed {
  /** The link's target, exactly as written. */
  target: string;
  /** Display text after the pipe, if present. */
  alias?: string;
}

const EINBETTUNG = /!\[\[([^\]|\n]+?)(?:\|([^\]\n]*))?\]\]/g;

/** Every medium embedded in a note, in reading order. */
export function findNoteEmbeds(markdown: string): NoteEmbed[] {
  if (!markdown) return [];
  const ergebnis: NoteEmbed[] = [];

  EINBETTUNG.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = EINBETTUNG.exec(markdown)) !== null) {
    const target = match[1].trim();
    // Only files with a recognisable media extension; an embedded note is not
    // a medium.
    if (mediaKind(target) === "other") continue;

    const entry: NoteEmbed = { target: target };
    const alias = match[2]?.trim();
    // For images Obsidian uses the part after | as a width.
    if (alias && !/^\d+$/.test(alias)) entry.alias = alias;
    ergebnis.push(entry);
  }

  return ergebnis;
}
