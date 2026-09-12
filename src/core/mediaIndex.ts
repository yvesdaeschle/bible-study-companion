/**
 * The media index: which file belongs to which verse.
 *
 * Layout of Resources/Bibel/Medien/media-index.md:
 *
 *     ---
 *     media_attachments:
 *       "1Mo 49:14":
 *         - file: "Resources/Files/Gebiet Issachar.png"
 *           title: "Karte des Zuteilungsgebiets"
 *       "Mt 24:14":
 *         - file: "Resources/Files/predigtwerk.mp3"
 *     ---
 *
 * Two decisions shape this file, and they are not symmetric:
 *
 * 1. **Writing happens exclusively by insertion.** The file is never rebuilt
 *    from a parsed structure — that would lose comments, custom fields and
 *    order, and a misreading would silently delete entries. That stays.
 *
 * 2. **Reading uses a real YAML parser.** A hand-written line-by-line parser
 *    used to sit here. It was forgiving, but it only saw what it would have
 *    written itself: a hand-made entry with `title` before `file` was
 *    invisible to it — and because it did not find it, the plugin entered the
 *    same file a second time. Reading does not have to be home-made; Obsidian
 *    ships a parser. So `readMediaAttachments` takes an already-parsed
 *    frontmatter, and the parsing itself happens in the adapter.
 *
 * That keeps the core free of Obsidian — and free of a YAML parser that only
 * pretends to be one.
 */

import { strip, zitiere } from "./yaml";

export interface MediaEntry {
  /** The file's vault path. */
  file: string;
  /** Display name; if absent, the filename is used. */
  title?: string;
}

export type MediaKind = "image" | "audio" | "video" | "pdf" | "other";

const BILD = ["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif"];
const AUDIO = ["mp3", "m4a", "wav", "ogg", "flac", "aac", "opus"];
const VIDEO = ["mp4", "mkv", "mov", "webm", "avi"];

/** Classifies a file by its extension. */
export function mediaKind(path: string): MediaKind {
  const endung = path.split(".").pop()?.toLowerCase() ?? "";
  if (BILD.includes(endung)) return "image";
  if (AUDIO.includes(endung)) return "audio";
  if (VIDEO.includes(endung)) return "video";
  if (endung === "pdf") return "pdf";
  return "other";
}

/** A file's display name when no title is stored. */
export function fallbackTitle(path: string): string {
  const name = path.split("/").pop() ?? path;
  return name.replace(/\.[^.]+$/, "");
}

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)/;

// Quoting and unquoting are not the media index's business but that of the
// rule by which YAML is written here at all — see core/yaml.ts.
export { zitiere } from "./yaml";

/**
 * A file's YAML part, or `null` when it has no frontmatter.
 *
 * Exposed so the adapter can have the result of an insertion checked by a real
 * YAML parser rather than by this module itself.
 */
export function frontmatterOf(markdown: string): string | null {
  const teil = parts(markdown);
  return teil.hasFrontmatter ? teil.yaml : null;
}

/** Splits frontmatter from body. */
function parts(markdown: string): { yaml: string; rumpf: string; hasFrontmatter: boolean } {
  const match = FRONTMATTER.exec(markdown);
  if (!match) return { yaml: "", rumpf: markdown, hasFrontmatter: false };
  return {
    yaml: match[1],
    rumpf: markdown.slice(match[0].length),
    hasFrontmatter: true,
  };
}

/**
 * Reads the `media_attachments` block out of an already-parsed frontmatter.
 *
 * What arrives here was produced by a real YAML parser — so the structure is
 * sound, but it comes from a file the user may edit by hand. Every value is
 * therefore checked rather than believed, and whatever does not fit is dropped
 * instead of blowing up the whole index.
 *
 * Keys stay exactly as they sit in the file — mapping them to a verse is the
 * caller's job via the reference parser, so that "1Mo 49:14" and
 * "1. Mose 49:14" both hit.
 */
export function readMediaAttachments(frontmatter: unknown): Map<string, MediaEntry[]> {
  const ergebnis = new Map<string, MediaEntry[]>();
  if (!frontmatter || typeof frontmatter !== "object" || Array.isArray(frontmatter)) {
    return ergebnis;
  }

  const block = (frontmatter as Record<string, unknown>).media_attachments;
  if (!block || typeof block !== "object" || Array.isArray(block)) return ergebnis;

  for (const [key, value] of Object.entries(block as Record<string, unknown>)) {
    const entries = readEntries(value);
    if (entries.length === 0) continue;
    // Two keys can differ as YAML and still coincide here (after the caller
    // normalises them, say).
    ergebnis.set(key, [...(ergebnis.get(key) ?? []), ...entries]);
  }
  return ergebnis;
}

/**
 * The entries under one verse key.
 *
 * Permitted are the list of mappings the plugin writes itself, a single entry
 * without a list, and the bare filename as a string — all three are forms that
 * come naturally by hand. The order of `file` and `title` does not matter.
 */
function readEntries(value: unknown): MediaEntry[] {
  const list = Array.isArray(value) ? value : [value];
  const ergebnis: MediaEntry[] = [];

  for (const raw of list) {
    if (typeof raw === "string") {
      if (raw.trim()) ergebnis.push({ file: raw.trim() });
      continue;
    }
    if (!raw || typeof raw !== "object") continue;

    const entry = raw as Record<string, unknown>;
    const file = entry.file;
    if (typeof file !== "string" || !file.trim()) continue;

    const title = entry.title;
    ergebnis.push(
      typeof title === "string" && title.trim()
        ? { file: file.trim(), title: title.trim() }
        : { file: file.trim() },
    );
  }
  return ergebnis;
}

/**
 * Do two written keys mean the same verse?
 *
 * With no help from outside it stays character equality. The adapter passes
 * canonicalisation in via the reference parser — only then does `1Mo 49:14`
 * also hit a block hand-written as `1. Mose 49,14`, instead of creating a
 * second one beside it.
 */
export type KeyComparison = (a: string, b: string) => boolean;

const CHAR_IDENTICAL: KeyComparison = (a, b) => a === b;

/** Is the file already listed under a key that means this verse? */
export function hasMediaEntry(
  index: Map<string, MediaEntry[]>,
  key: string,
  file: string,
  sameVerse: KeyComparison = CHAR_IDENTICAL,
): boolean {
  for (const [vorhandener, entries] of index) {
    if (!sameVerse(vorhandener, key)) continue;
    if (entries.some((e) => e.file === file)) return true;
  }
  return false;
}

/**
 * Inserts an entry and returns the complete file.
 *
 * Existing lines are not touched. If the verse key already exists, the new
 * entry is appended after its last one; otherwise a new block goes to the end
 * of `media_attachments`.
 *
 * If the file is already listed, everything stays unchanged.
 */
export function addMediaEntry(
  markdown: string,
  /**
   * What the index already holds, read with a real YAML parser.
   *
   * Deliberately determined outside and not in here: a writer that confirms
   * its own reading only confirms that both share the same misconception. That
   * is exactly how a hand-made entry slipped past and got written a second
   * time.
   */
  existing: Map<string, MediaEntry[]>,
  key: string,
  file: string,
  title?: string,
  sameVerse: KeyComparison = CHAR_IDENTICAL,
): string {
  if (hasMediaEntry(existing, key, file, sameVerse)) return markdown;

  const linesFor = (keyIndent2: string, entryIndent: string) => {
    const out = [`${entryIndent}- file: ${zitiere(file)}`];
    if (title) out.push(`${entryIndent}  title: ${zitiere(title)}`);
    return { keyLine: `${keyIndent2}${zitiere(key)}:`, entry: out };
  };

  const vorgabe = linesFor("  ", "    ");

  const { yaml, rumpf, hasFrontmatter } = parts(markdown);

  /*
   * Case 1: no frontmatter at all — bolted shut.
   *
   * `parts` also says "no frontmatter" when the file starts with `---` but the
   * closing marker is missing. Without this check the inserter put a whole new
   * frontmatter in front, and the unfinished one slid into the body along with
   * its entries: nothing was lost, but the index no longer saw the entries and
   * created them a second time on the next run. `staysReadable` could not
   * catch it — it had found nothing to read beforehand and therefore had
   * nothing to preserve.
   *
   * A file that looks like this is damaged. It belongs to the user.
   */
  if (!hasFrontmatter) {
    if (hasStartedFrontmatter(markdown)) return markdown;
    const header = [
      "---",
      "media_attachments:",
      vorgabe.keyLine,
      ...vorgabe.entry,
      "---",
      "",
    ].join("\n");
    return markdown.trim() === "" ? header : `${header}\n${markdown}`;
  }

  const lines = yaml.split(/\r?\n/);
  // Keep the file's line endings. A file written with CRLF should not end up
  // with mixed endings just because a line is added here.
  const eol = yaml.includes("\r\n") ? "\r\n" : "\n";
  const together = (z: string[]) => `---${eol}${z.join(eol)}${eol}---${eol}${rumpf}`;
  const blockStart = lines.findIndex((z) => /^media_attachments\s*:/.test(z));

  // Case 2: frontmatter without media_attachments.
  if (blockStart < 0) {
    lines.push("media_attachments:", vorgabe.keyLine, ...vorgabe.entry);
    return together(lines);
  }

  // If there is already a value right of the colon, the block is not a block
  // mapping but a flow mapping ("media_attachments: {}"). An indented line
  // beneath it would then be invalid YAML — and would destroy the file's
  // entire frontmatter, every other field with it.
  const valueRight = /^media_attachments\s*:(.*)$/.exec(lines[blockStart])?.[1].trim() ?? "";
  if (valueRight !== "") {
    // The empty flow mapping means the same as an empty block and may
    // therefore be rewritten. Everything else stays untouched.
    if (valueRight !== "{}") return markdown;
    lines[blockStart] = "media_attachments:";
  }

  // Find the end of the block: the first unindented line after it.
  let blockEnde = lines.length;
  for (let i = blockStart + 1; i < lines.length; i++) {
    if (lines[i].trim() !== "" && !/^\s/.test(lines[i])) {
      blockEnde = i;
      break;
    }
  }

  // Case 3: a key meaning the same verse is already there — insert after it.
  // Comparison goes through the verse and not the string: otherwise a block
  // hand-written as "1. Mose 49:14" would get a second one named "1Mo 49:14"
  // beside it, and the same file would then appear twice in the study pane.
  let keyLine = -1;
  for (let i = blockStart + 1; i < blockEnde; i++) {
    const match = /^\s{1,4}(".*?"|'.*?'|\S.*?)\s*:\s*$/.exec(lines[i]);
    if (match && sameVerse(strip(match[1]), key)) {
      keyLine = i;
      break;
    }
  }

  if (keyLine >= 0) {
    let insertRef = keyLine + 1;
    // Adopt the indentation of the existing entries. Someone who wrote six
    // spaces by hand would otherwise get a list with two different
    // indentations — and hence invalid YAML.
    let entryIndent: string | null = null;
    for (let i = keyLine + 1; i < blockEnde; i++) {
      // Another verse key ends this section.
      if (/^\s{1,4}(".*?"|'.*?'|\S.*?)\s*:\s*$/.test(lines[i])) break;
      if (lines[i].trim() === "") break;
      const dash = /^(\s+)-\s/.exec(lines[i]);
      if (dash && entryIndent === null) entryIndent = dash[1];
      insertRef = i + 1;
    }
    const keyIndent = /^(\s*)/.exec(lines[keyLine])?.[1] ?? "  ";
    const selected = linesFor(keyIndent, entryIndent ?? `${keyIndent}  `);
    lines.splice(insertRef, 0, ...selected.entry);
  } else {
    // Case 4: new verse key at the end of the block, in the indentation of
    // the existing keys.
    let keyIndent: string | null = null;
    let entryIndent: string | null = null;
    for (let i = blockStart + 1; i < blockEnde; i++) {
      if (keyIndent === null) {
        const key = /^(\s{1,4})(".*?"|'.*?'|\S.*?)\s*:\s*$/.exec(lines[i]);
        if (key) keyIndent = key[1];
      }
      if (entryIndent === null) {
        const dash = /^(\s+)-\s/.exec(lines[i]);
        if (dash) entryIndent = dash[1];
      }
    }
    const childIndent = keyIndent ?? "  ";
    const selected = linesFor(childIndent, entryIndent ?? `${childIndent}  `);
    lines.splice(blockEnde, 0, selected.keyLine, ...selected.entry);
  }

  return together(lines);
}

/**
 * Does the file start with `---` without the frontmatter ever being closed?
 *
 * To `parts` that is the same as "no frontmatter at all", and the difference
 * matters: in one case a frontmatter may be created, in the other an
 * unfinished one would end up in the middle of the body.
 */
export function hasStartedFrontmatter(markdown: string): boolean {
  if (!/^---\r?\n/.test(markdown)) return false;
  return !FRONTMATTER.test(markdown);
}

/**
 * Is there a value right of `media_attachments:` on the same line?
 *
 * `media_attachments: { "Mt 24:14": [] }` and `media_attachments: *anchor` are
 * valid YAML, but the line-by-line inserter cannot indent anything beneath
 * them without taking the frontmatter apart. So it leaves the file untouched —
 * and with this answer the caller can say *why* nothing was written, instead
 * of settling for "has a form the inserter cannot handle". The empty mapping
 * `{}` does not count: it may be rewritten, since it means the same as an
 * empty block.
 */
export function istFlussAbbildung(markdown: string): boolean {
  const { yaml, hasFrontmatter } = parts(markdown);
  if (!hasFrontmatter) return false;
  for (const line of yaml.split(/\r?\n/)) {
    const match = /^media_attachments\s*:(.*)$/.exec(line);
    if (!match) continue;
    const rechts = match[1].trim();
    return rechts !== "" && rechts !== "{}";
  }
  return false;
}

/** Skeleton for a newly created index file. */
export function emptyMediaIndex(): string {
  return [
    "---",
    "media_attachments:",
    "---",
    "",
    "# Medien zur Bibel",
    "",
    "Diese Datei ordnet Bildern, Audio und PDFs einen Bibelvers zu.",
    "Sie wird vom Plugin gepflegt, kann aber von Hand ergänzt werden.",
    "",
  ].join("\n");
}

/**
 * Removes an entry from the media index and returns the modified file.
 *
 * Looks for the entry's line(s) under the given verse. If the verse key is
 * left with no entries, the key is removed too. If the file is not listed,
 * everything stays unchanged.
 */
export function removeMediaEntry(
  markdown: string,
  existing: Map<string, MediaEntry[]>,
  key: string,
  file: string,
  sameVerse: KeyComparison = CHAR_IDENTICAL,
): string {
  if (!hasMediaEntry(existing, key, file, sameVerse)) return markdown;

  const { yaml, rumpf, hasFrontmatter } = parts(markdown);
  if (!hasFrontmatter) return markdown;

  const lines = yaml.split(/\r?\n/);
  const eol = yaml.includes("\r\n") ? "\r\n" : "\n";
  const together = (z: string[]) => `---${eol}${z.join(eol)}${eol}---${eol}${rumpf}`;

  const blockStart = lines.findIndex((z) => /^media_attachments\s*:/.test(z));
  if (blockStart < 0) return markdown;

  // Find the end of the block
  let blockEnde = lines.length;
  for (let i = blockStart + 1; i < lines.length; i++) {
    if (lines[i].trim() !== "" && !/^\s/.test(lines[i])) {
      blockEnde = i;
      break;
    }
  }

  // Find the matching verse key
  let keyLine = -1;
  for (let i = blockStart + 1; i < blockEnde; i++) {
    const match = /^\s{1,4}(".*?"|'.*?'|\S.*?)\s*:\s*$/.exec(lines[i]);
    if (match && sameVerse(strip(match[1]), key)) {
      keyLine = i;
      break;
    }
  }
  if (keyLine < 0) return markdown;

  // Find this verse's range
  let verseEnd = blockEnde;
  for (let i = keyLine + 1; i < blockEnde; i++) {
    if (/^\s{1,4}(".*?"|'.*?'|\S.*?)\s*:\s*$/.test(lines[i])) {
      verseEnd = i;
      break;
    }
  }

  // Parse the individual entries
  interface EntryRange {
    start: number;
    end: number;
    file: string;
  }
  const entries: EntryRange[] = [];
  let currentEntry: { start: number; file: string } | null = null;

  for (let i = keyLine + 1; i < verseEnd; i++) {
    const line = lines[i];
    // An entry starts with a dash
    const dashMatch = /^\s*-\s+(.*)$/.exec(line);
    if (dashMatch) {
      if (currentEntry) {
        entries.push({ start: currentEntry.start, end: i, file: currentEntry.file });
      }
      const rest = dashMatch[1].trim();
      const fileMatch = /^file:\s*(".*?"|'.*?'|\S.*?)\s*$/.exec(rest);
      const foundFile = fileMatch ? strip(fileMatch[1]) : strip(rest);
      currentEntry = { start: i, file: foundFile };
    } else if (currentEntry) {
      const filePropMatch = /^\s+file:\s*(".*?"|'.*?'|\S.*?)\s*$/.exec(line);
      if (filePropMatch) {
        currentEntry.file = strip(filePropMatch[1]);
      }
    }
  }
  if (currentEntry) {
    entries.push({ start: currentEntry.start, end: verseEnd, file: currentEntry.file });
  }

  const indexToDelete = entries.findIndex((e) => e.file === file);
  if (indexToDelete < 0) return markdown;

  const toDelete = entries[indexToDelete];

  // If this was the only entry for the verse: remove the whole verse section
  if (entries.length <= 1) {
    lines.splice(keyLine, verseEnd - keyLine);
  } else {
    // Remove only this entry's lines
    lines.splice(toDelete.start, toDelete.end - toDelete.start);
  }

  return together(lines);
}
