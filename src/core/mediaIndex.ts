/**
 * The media index: which file belongs to which verse.
 *
 * Layout of _System/Bibel/medien-index.md:
 *
 *     ---
 *     media_attachments:
 *       "1Mo 49:14":
 *         - file: "_System/Anhänge/Gebiet Issachar.png"
 *           title: "Karte des Zuteilungsgebiets"
 *       "Mt 24:14":
 *         - file: "_System/Anhänge/predigtwerk.mp3"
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

import { strip, quote } from "./yaml";

export interface MediaEntry {
  /** The file's vault path. */
  file: string;
  /** Display name; if absent, the filename is used. */
  title?: string;
}

export type MediaKind = "image" | "audio" | "video" | "pdf" | "other";

const IMAGE = ["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif"];
const AUDIO = ["mp3", "m4a", "wav", "ogg", "flac", "aac", "opus"];
const VIDEO = ["mp4", "mkv", "mov", "webm", "avi"];

/** Classifies a file by its extension. */
export function mediaKind(path: string): MediaKind {
  const extension = path.split(".").pop()?.toLowerCase() ?? "";
  if (IMAGE.includes(extension)) return "image";
  if (AUDIO.includes(extension)) return "audio";
  if (VIDEO.includes(extension)) return "video";
  if (extension === "pdf") return "pdf";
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
export { quote } from "./yaml";

/**
 * A file's YAML part, or `null` when it has no frontmatter.
 *
 * Exposed so the adapter can have the result of an insertion checked by a real
 * YAML parser rather than by this module itself.
 */
export function frontmatterOf(markdown: string): string | null {
  const part = parts(markdown);
  return part.hasFrontmatter ? part.yaml : null;
}

/** Splits frontmatter from body. */
function parts(markdown: string): { yaml: string; body: string; hasFrontmatter: boolean } {
  const match = FRONTMATTER.exec(markdown);
  if (!match) return { yaml: "", body: markdown, hasFrontmatter: false };
  return {
    yaml: match[1],
    body: markdown.slice(match[0].length),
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
  const result = new Map<string, MediaEntry[]>();
  if (!frontmatter || typeof frontmatter !== "object" || Array.isArray(frontmatter)) {
    return result;
  }

  const block = (frontmatter as Record<string, unknown>).media_attachments;
  if (!block || typeof block !== "object" || Array.isArray(block)) return result;

  for (const [key, value] of Object.entries(block as Record<string, unknown>)) {
    const entries = readEntries(value);
    if (entries.length === 0) continue;
    // Two keys can differ as YAML and still coincide here (after the caller
    // normalises them, say).
    result.set(key, [...(result.get(key) ?? []), ...entries]);
  }
  return result;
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
  const result: MediaEntry[] = [];

  for (const raw of list) {
    if (typeof raw === "string") {
      if (raw.trim()) result.push({ file: raw.trim() });
      continue;
    }
    if (!raw || typeof raw !== "object") continue;

    const entry = raw as Record<string, unknown>;
    const file = entry.file;
    if (typeof file !== "string" || !file.trim()) continue;

    const title = entry.title;
    result.push(
      typeof title === "string" && title.trim()
        ? { file: file.trim(), title: title.trim() }
        : { file: file.trim() },
    );
  }
  return result;
}

/**
 * Do two written keys mean the same verse?
 *
 * With no help from outside it stays character equality. The adapter passes
 * canonicalisation in via the reference parser — only then does `1Mo 49:14`
 * also hit a block hand-written as `1. Mose 49,14`, instead of creating a
 * second one beside it.
 */
type KeyComparison = (a: string, b: string) => boolean;

const CHAR_IDENTICAL: KeyComparison = (a, b) => a === b;

/** Is the file already listed under a key that means this verse? */
/** A bare filename in the index means the same file as its full vault path. */
export function sameFile(a: string, b: string): boolean {
  return a === b || (!a.includes("/") && b.endsWith(`/${a}`)) || (!b.includes("/") && a.endsWith(`/${b}`));
}

export function hasMediaEntry(
  index: Map<string, MediaEntry[]>,
  key: string,
  file: string,
  sameVerse: KeyComparison = CHAR_IDENTICAL,
): boolean {
  for (const [existingKey, entries] of index) {
    if (!sameVerse(existingKey, key)) continue;
    if (entries.some((e) => sameFile(e.file, file))) return true;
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

  const linesFor = (keyIndentation: string, entryIndent: string) => {
    const out = [`${entryIndent}- file: ${quote(file)}`];
    if (title) out.push(`${entryIndent}  title: ${quote(title)}`);
    return { keyLine: `${keyIndentation}${quote(key)}:`, entry: out };
  };

  const fallback = linesFor("  ", "    ");

  const { yaml, body, hasFrontmatter } = parts(markdown);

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
      fallback.keyLine,
      ...fallback.entry,
      "---",
      "",
    ].join("\n");
    return markdown.trim() === "" ? header : `${header}\n${markdown}`;
  }

  const lines = yaml.split(/\r?\n/);
  // Keep the file's line endings. A file written with CRLF should not end up
  // with mixed endings just because a line is added here.
  const eol = yaml.includes("\r\n") ? "\r\n" : "\n";
  const reassemble = (z: string[]) => `---${eol}${z.join(eol)}${eol}---${eol}${body}`;
  const blockStart = lines.findIndex((z) => /^media_attachments\s*:/.test(z));

  // Case 2: frontmatter without media_attachments.
  if (blockStart < 0) {
    lines.push("media_attachments:", fallback.keyLine, ...fallback.entry);
    return reassemble(lines);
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
  let blockEnd = lines.length;
  for (let i = blockStart + 1; i < lines.length; i++) {
    if (lines[i].trim() !== "" && !/^\s/.test(lines[i])) {
      blockEnd = i;
      break;
    }
  }

  // Case 3: a key meaning the same verse is already there — insert after it.
  // Comparison goes through the verse and not the string: otherwise a block
  // hand-written as "1. Mose 49:14" would get a second one named "1Mo 49:14"
  // beside it, and the same file would then appear twice in the study pane.
  let keyLine = -1;
  for (let i = blockStart + 1; i < blockEnd; i++) {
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
    for (let i = keyLine + 1; i < blockEnd; i++) {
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
    for (let i = blockStart + 1; i < blockEnd; i++) {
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
    lines.splice(blockEnd, 0, selected.keyLine, ...selected.entry);
  }

  return reassemble(lines);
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
export function isFlowMapping(markdown: string): boolean {
  const { yaml, hasFrontmatter } = parts(markdown);
  if (!hasFrontmatter) return false;
  for (const line of yaml.split(/\r?\n/)) {
    const match = /^media_attachments\s*:(.*)$/.exec(line);
    if (!match) continue;
    const right = match[1].trim();
    return right !== "" && right !== "{}";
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

  const { yaml, body, hasFrontmatter } = parts(markdown);
  if (!hasFrontmatter) return markdown;

  const lines = yaml.split(/\r?\n/);
  const eol = yaml.includes("\r\n") ? "\r\n" : "\n";
  const reassemble = (z: string[]) => `---${eol}${z.join(eol)}${eol}---${eol}${body}`;

  const blockStart = lines.findIndex((z) => /^media_attachments\s*:/.test(z));
  if (blockStart < 0) return markdown;

  // Find the end of the block
  let blockEnd = lines.length;
  for (let i = blockStart + 1; i < lines.length; i++) {
    if (lines[i].trim() !== "" && !/^\s/.test(lines[i])) {
      blockEnd = i;
      break;
    }
  }

  const isKey = (line: string) => /^\s{1,4}(".*?"|'.*?'|\S.*?)\s*:\s*$/.test(line);
  // Every key that means this verse: one written by hand („1. Mose 49:14“) can
  // stand beside the plugin's own („1Mo 49:14“), and the file may be under either.
  for (let keyLine = blockStart + 1; keyLine < blockEnd; keyLine++) {
    const match = /^\s{1,4}(".*?"|'.*?'|\S.*?)\s*:\s*$/.exec(lines[keyLine]);
    if (!match || !sameVerse(strip(match[1]), key)) continue;

    // Find this verse's range
    let verseEnd = blockEnd;
    for (let i = keyLine + 1; i < blockEnd; i++) {
      if (isKey(lines[i])) {
        verseEnd = i;
        break;
      }
    }

    const entries = entryRanges(lines, keyLine, verseEnd);
    // As `hasMediaEntry` compares: a bare filename is the file at any path.
    const toDelete = entries.find((e) => sameFile(e.file, file));
    if (!toDelete) continue;

    // If this was the only entry for the verse: the key goes with it — up to the
    // entry's last line, not up to the next key.
    if (entries.length <= 1) {
      lines.splice(keyLine, toDelete.end - keyLine);
    } else {
      // Remove only this entry's lines
      lines.splice(toDelete.start, toDelete.end - toDelete.start);
    }
    return reassemble(lines);
  }
  return markdown;
}

interface EntryRange {
  start: number;
  end: number;
  file: string;
}

/**
 * The entries under the verse key at `keyLine`, up to `verseEnd`. An entry ends
 * at its own last *content* line: blank lines and comments after it belong to
 * what follows, and they stay when the entry goes.
 */
function entryRanges(lines: string[], keyLine: number, verseEnd: number): EntryRange[] {
  const isContent = (line: string) => line.trim() !== "" && !/^\s*#/.test(line);
  const entries: EntryRange[] = [];
  let currentEntry: { start: number; last: number; file: string } | null = null;
  // The form without a list: `file:` and `title:` indented directly under the
  // verse key. The reader takes it for a single entry, so the remover does too.
  let mappingEntry: { start: number; last: number; file: string | null } | null = null;

  for (let i = keyLine + 1; i < verseEnd; i++) {
    const line = lines[i];
    // An entry starts with a dash
    const dashMatch = /^\s*-\s+(.*)$/.exec(line);
    if (dashMatch) {
      if (currentEntry) {
        entries.push({ start: currentEntry.start, end: currentEntry.last + 1, file: currentEntry.file });
      }
      const rest = dashMatch[1].trim();
      const fileMatch = /^file:\s*(".*?"|'.*?'|\S.*?)\s*$/.exec(rest);
      const foundFile = fileMatch ? strip(fileMatch[1]) : strip(rest);
      currentEntry = { start: i, last: i, file: foundFile };
    } else if (currentEntry) {
      if (isContent(line)) currentEntry.last = i;
      const filePropMatch = /^\s+file:\s*(".*?"|'.*?'|\S.*?)\s*$/.exec(line);
      if (filePropMatch) {
        currentEntry.file = strip(filePropMatch[1]);
      }
    } else if (isContent(line)) {
      mappingEntry ??= { start: i, last: i, file: null };
      mappingEntry.last = i;
      const filePropMatch = /^\s+file:\s*(".*?"|'.*?'|\S.*?)\s*$/.exec(line);
      if (filePropMatch) mappingEntry.file = strip(filePropMatch[1]);
    }
  }
  if (currentEntry) {
    entries.push({ start: currentEntry.start, end: currentEntry.last + 1, file: currentEntry.file });
  } else if (mappingEntry && mappingEntry.file !== null) {
    entries.push({ start: mappingEntry.start, end: mappingEntry.last + 1, file: mappingEntry.file });
  }
  return entries;
}

/**
 * Rewrites `file:` entries in the media index frontmatter after a linked file
 * is renamed or moved. Line by line, preserving comments and custom fields.
 */
export function rewriteMediaPaths(
  markdown: string,
  moves: ReadonlyMap<string, string>,
): { text: string; rewritten: number } {
  const lines = markdown.split(/(?<=\n)/);
  const byName = new Map<string, string>();
  const named = new Map<string, number>();
  for (const [from, to] of moves) {
    const name = from.split("/").pop() ?? from;
    named.set(name, (named.get(name) ?? 0) + 1);
    byName.set(name, to);
  }
  for (const [name, count] of named) if (count > 1) byName.delete(name);
  let inFrontmatter = false;
  let inMediaBlock = false;
  let fences = 0;
  let rewritten = 0;
  const out = lines.map((line, index) => {
    const bare = line.replace(/\r?\n$/, "");
    if (bare === "---" && fences < 2 && (index === 0 || inFrontmatter)) {
      fences++;
      inFrontmatter = fences === 1;
      return line;
    }
    if (!inFrontmatter) return line;
    if (/^\S/.test(bare)) inMediaBlock = /^media_attachments\s*:/.test(bare);
    const match = MEDIA_VALUE_LINE.exec(bare);
    if (!match) return line;
    const value =
      match[2] !== undefined
        ? match[2].replace(/\\(["\\])/g, "$1")
        : match[3] !== undefined
          ? match[3].replace(/''/g, "'")
          : match[4];
    const target = moves.get(value) ?? (inMediaBlock ? byName.get(value) : undefined);
    if (target === undefined) return line;
    rewritten++;
    return `${match[1]}${quote(target)}${line.slice(bare.length)}`;
  });
  return { text: out.join(""), rewritten };
}

const MEDIA_VALUE_LINE =
  /^(\s*(?:-\s+)?(?:(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s"'#-][^#]*?)\s*:\s+)?)(?:"((?:[^"\\]|\\.)*)"|'((?:[^']|'')*)'|(\S.*?))\s*$/;
