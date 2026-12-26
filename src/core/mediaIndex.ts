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
  const slash = path.lastIndexOf("/");
  const dot = path.lastIndexOf(".");
  if (dot <= slash || dot === path.length - 1) return "other";
  const extension = path.slice(dot + 1).toLowerCase();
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

const FRONTMATTER = /^(\uFEFF?)---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(\r?\n|$)/;

const VERSE_KEY_LINE =
  /^(\s+)("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|(?!-\s)(?!#)\S.*?)[ \t]*:[ \t]*(?:#.*)?$/;

const INLINE_VERSE_KEY_LINE =
  /^(\s+)("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|(?!-\s)(?!#)\S.*?)[ \t]*:[ \t]+(\S.*)$/;

/** Returns the indentation of a sibling verse key line (block or inline), or `null`. */
function siblingKeyIndent(line: string): string | null {
  const block = VERSE_KEY_LINE.exec(line);
  if (block) return block[1];
  const inline = INLINE_VERSE_KEY_LINE.exec(line);
  return inline ? inline[1] : null;
}

/** The non-comment value right of `media_attachments:`, or `null` on other lines. */
function mediaBlockRight(line: string): string | null {
  const match = /^media_attachments[ \t]*:(.*)$/.exec(line);
  if (!match) return null;
  const raw = match[1].trim();
  if (!raw || raw.startsWith("#")) return "";
  if (raw.startsWith('"') || raw.startsWith("'")) return raw;
  return raw.replace(/[ \t]+#.*$/, "").trim();
}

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
function parts(markdown: string): { bom: string; yaml: string; body: string; hasFrontmatter: boolean; eol: string } {
  const match = FRONTMATTER.exec(markdown);
  if (!match) {
    return {
      bom: markdown.startsWith("\uFEFF") ? "\uFEFF" : "",
      yaml: "",
      body: markdown,
      hasFrontmatter: false,
      eol: markdown.includes("\r\n") ? "\r\n" : "\n",
    };
  }
  return {
    bom: match[1] ?? "",
    yaml: match[2] ?? "",
    body: markdown.slice(match[0].length),
    hasFrontmatter: true,
    eol: match[0].includes("\r\n") ? "\r\n" : "\n",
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
  const na = a.normalize("NFC").replace(/^\/+/, "");
  const nb = b.normalize("NFC").replace(/^\/+/, "");
  if (!na || !nb) return false;
  return na === nb || (!na.includes("/") && nb.endsWith(`/${na}`)) || (!nb.includes("/") && na.endsWith(`/${nb}`));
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

  const cleanTitle = title?.trim();
  const linesFor = (keyIndentation: string, entryIndent: string) => {
    const out = [`${entryIndent}- file: ${quote(file)}`];
    if (cleanTitle) out.push(`${entryIndent}  title: ${quote(cleanTitle)}`);
    return { keyLine: `${keyIndentation}${quote(key)}:`, entry: out };
  };

  const fallback = linesFor("  ", "    ");

  const { bom, yaml, body, hasFrontmatter, eol } = parts(markdown);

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
    ].join(eol);
    return markdown.trim() === "" ? header : `${header}${eol}${markdown}`;
  }

  const lines = yaml === "" ? [] : yaml.split(/\r?\n/);
  const reassemble = (z: string[]) => `${bom}---${eol}${z.join(eol)}${eol}---${eol}${body}`;
  const blockStart = lines.findIndex((z) => mediaBlockRight(z) !== null);

  // Case 2: frontmatter without media_attachments.
  if (blockStart < 0) {
    lines.push("media_attachments:", fallback.keyLine, ...fallback.entry);
    return reassemble(lines);
  }

  // If there is already a value right of the colon, the block is not a block
  // mapping but a flow mapping ("media_attachments: {}"). An indented line
  // beneath it would then be invalid YAML — and would destroy the file's
  // entire frontmatter, every other field with it.
  const valueRight = mediaBlockRight(lines[blockStart]) ?? "";
  if (valueRight !== "") {
    // The empty flow mapping means the same as an empty block and may
    // therefore be rewritten. Everything else stays untouched.
    if (valueRight !== "{}") return markdown;
    lines[blockStart] = "media_attachments:";
  }

  // Find the end of the block: the first unindented non-comment line after it.
  let blockEnd = lines.length;
  for (let i = blockStart + 1; i < lines.length; i++) {
    if (lines[i].trim() !== "" && !/^\s/.test(lines[i]) && !lines[i].startsWith("#")) {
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
    const match = VERSE_KEY_LINE.exec(lines[i]);
    if (match && sameVerse(strip(match[2]), key)) {
      keyLine = i;
      break;
    }
    const inlineMatch = INLINE_VERSE_KEY_LINE.exec(lines[i]);
    if (inlineMatch && sameVerse(strip(inlineMatch[2]), key)) {
      // Inline scalar/flow value for this verse cannot be extended line-by-line safely.
      return markdown;
    }
  }

  if (keyLine >= 0) {
    const keyIndent = VERSE_KEY_LINE.exec(lines[keyLine])?.[1] ?? "  ";
    let insertRef = keyLine + 1;
    // Adopt the indentation of the existing entries. Someone who wrote six
    // spaces by hand would otherwise get a list with two different
    // indentations — and hence invalid YAML.
    let entryIndent: string | null = null;
    const contentLines: number[] = [];
    for (let i = keyLine + 1; i < blockEnd; i++) {
      // Another sibling verse key (block or inline) ends this section.
      const nextIndent = siblingKeyIndent(lines[i]);
      if (nextIndent !== null && nextIndent.length <= keyIndent.length) break;
      if (lines[i].trim() === "") break;
      const dash = /^(\s+)-\s/.exec(lines[i]);
      if (dash && entryIndent === null) entryIndent = dash[1];
      if (!/^\s*#/.test(lines[i])) contentLines.push(i);
      insertRef = i + 1;
    }
    if (entryIndent === null && contentLines.length > 0) {
      // Existing single mapping without `- `: refuse flow syntax, otherwise
      // promote the block mapping to a one-item list before appending.
      const firstContent = contentLines[0];
      const firstTrim = lines[firstContent].trim();
      if (firstTrim.startsWith("{") || firstTrim.startsWith("[")) return markdown;
      const contentIndent = /^(\s*)/.exec(lines[firstContent])?.[1] ?? `${keyIndent}  `;
      lines[firstContent] = `${contentIndent}- ${lines[firstContent].slice(contentIndent.length)}`;
      for (const idx of contentLines.slice(1)) {
        lines[idx] = `  ${lines[idx]}`;
      }
      entryIndent = contentIndent;
    }
    const selected = linesFor(keyIndent, entryIndent ?? `${keyIndent}  `);
    lines.splice(insertRef, 0, ...selected.entry);
  } else {
    // Case 4: new verse key at the end of the block, in the indentation of
    // the existing keys.
    let keyIndent: string | null = null;
    let entryIndent: string | null = null;
    for (let i = blockStart + 1; i < blockEnd; i++) {
      if (keyIndent === null) {
        const foundIndent = siblingKeyIndent(lines[i]);
        if (foundIndent !== null) keyIndent = foundIndent;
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
  if (!/^\uFEFF?---[ \t]*\r?\n/.test(markdown)) return false;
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
    const right = mediaBlockRight(line);
    if (right === null) continue;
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

  const { bom, yaml, body, hasFrontmatter, eol } = parts(markdown);
  if (!hasFrontmatter) return markdown;

  const lines = yaml === "" ? [] : yaml.split(/\r?\n/);
  const reassemble = (z: string[]) => `${bom}---${eol}${z.join(eol)}${eol}---${eol}${body}`;

  const blockStart = lines.findIndex((z) => mediaBlockRight(z) !== null);
  if (blockStart < 0) return markdown;

  // Find the end of the block
  let blockEnd = lines.length;
  for (let i = blockStart + 1; i < lines.length; i++) {
    if (lines[i].trim() !== "" && !/^\s/.test(lines[i]) && !lines[i].startsWith("#")) {
      blockEnd = i;
      break;
    }
  }

  // Every key that means this verse: one written by hand („1. Mose 49:14“) can
  // stand beside the plugin's own („1Mo 49:14“), and the file may be under either.
  for (let keyLine = blockStart + 1; keyLine < blockEnd; keyLine++) {
    const inlineMatch = INLINE_VERSE_KEY_LINE.exec(lines[keyLine]);
    if (inlineMatch && sameVerse(strip(inlineMatch[2]), key)) {
      const parsedInline = parseMediaValueLine(lines[keyLine], inlineMatch[1].length);
      if (parsedInline && !parsedInline.value.startsWith("[") && !parsedInline.value.startsWith("{") && sameFile(parsedInline.value, file)) {
        lines.splice(keyLine, 1);
        return reassemble(lines);
      }
      continue;
    }

    const match = VERSE_KEY_LINE.exec(lines[keyLine]);
    if (!match || !sameVerse(strip(match[2]), key)) continue;
    const keyIndent = match[1];

    // Find this verse's range (stop at any sibling block or inline verse key).
    let verseEnd = blockEnd;
    for (let i = keyLine + 1; i < blockEnd; i++) {
      const nextIndent = siblingKeyIndent(lines[i]);
      if (nextIndent !== null && nextIndent.length <= keyIndent.length) {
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
    const parsed = parseMediaValueLine(line, 0);
    // An entry starts with a dash
    const dashMatch = /^\s*-\s+(.*)$/.exec(line);
    if (dashMatch) {
      if (currentEntry) {
        entries.push({ start: currentEntry.start, end: currentEntry.last + 1, file: currentEntry.file });
      }
      const foundFile =
        parsed && (parsed.key === "file" || parsed.key === null)
          ? parsed.value
          : strip(dashMatch[1].trim());
      currentEntry = { start: i, last: i, file: foundFile };
    } else if (currentEntry) {
      if (isContent(line)) currentEntry.last = i;
      if (parsed && parsed.key === "file") {
        currentEntry.file = parsed.value;
      }
    } else if (isContent(line)) {
      mappingEntry ??= { start: i, last: i, file: null };
      mappingEntry.last = i;
      if (parsed && parsed.key === "file") mappingEntry.file = parsed.value;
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
  if (hasStartedFrontmatter(markdown)) return { text: markdown, rewritten: 0 };
  const lines = markdown.match(/[^\n]*\n|[^\n]+/g) ?? [""];
  const normMoves = new Map<string, string>();
  const byName = new Map<string, string>();
  const named = new Map<string, number>();
  for (const [from, to] of moves) {
    const normFrom = from.normalize("NFC");
    normMoves.set(normFrom, to);
    const name = normFrom.split("/").pop() ?? normFrom;
    named.set(name, (named.get(name) ?? 0) + 1);
    byName.set(name, to);
  }
  for (const [name, count] of named) if (count > 1) byName.delete(name);
  let inFrontmatter = false;
  let inMediaBlock = false;
  let mediaChildIndent: number | null = null;
  let fences = 0;
  let rewritten = 0;
  const out = lines.map((line, index) => {
    const bare = line.replace(/\r?\n$/, "");
    const fenceLine = index === 0 ? bare.replace(/^\uFEFF/, "") : bare;
    if (/^---[ \t]*$/.test(fenceLine) && fences < 2 && (index === 0 || inFrontmatter)) {
      fences++;
      inFrontmatter = fences === 1;
      return line;
    }
    if (!inFrontmatter) return line;
    if (/^\S/.test(bare) && !bare.startsWith("#")) {
      inMediaBlock = mediaBlockRight(bare) !== null;
      mediaChildIndent = null;
      return line;
    }
    if (!inMediaBlock) return line;
    const trimmed = bare.trim();
    if (!trimmed || trimmed.startsWith("#")) return line;
    const indent = /^[ \t]*/.exec(bare)?.[0].length ?? 0;
    if (mediaChildIndent === null) mediaChildIndent = indent;

    const parsed = parseMediaValueLine(bare, indent);
    if (!parsed) return line;
    // Rewrite `file:` values, bare list items, and inline verse-key string values;
    // never rewrite `title:` or other arbitrary nested fields.
    const allowed =
      parsed.key === "file" ||
      (parsed.isListItem && parsed.key === null) ||
      (!parsed.isListItem && indent === mediaChildIndent);
    if (!allowed) return line;

    const normValue = parsed.value.normalize("NFC");
    const target = normMoves.get(normValue) ?? byName.get(normValue);
    if (target === undefined) return line;
    rewritten++;
    return `${parsed.prefix}${quote(target)}${parsed.suffix}${line.slice(bare.length)}`;
  });
  return { text: out.join(""), rewritten };
}

interface ParsedMediaLine {
  prefix: string;
  key: string | null;
  value: string;
  isListItem: boolean;
  suffix: string;
}

/**
 * Linear-time parser for a single YAML value line inside `media_attachments`.
 * Avoids regex backtracking on arbitrary hand-edited lines.
 */
function parseMediaValueLine(bare: string, indent: number): ParsedMediaLine | null {
  const lead = /^[ \t]*(?:-[ \t]+)?/.exec(bare)?.[0] ?? "";
  const isListItem = lead.trimStart().startsWith("-");
  let pos = lead.length;
  if (pos >= bare.length || bare[pos] === "#") return null;

  let key: string | null = null;
  // Try reading an optional mapping key followed by `: ` (or `:\t`).
  const keyEnd = readOptionalKeyEnd(bare, pos);
  if (keyEnd !== null) {
    key = strip(bare.slice(pos, keyEnd.colon));
    pos = keyEnd.after;
    if (pos >= bare.length || bare[pos] === "#") return null;
  }

  let value: string;
  let suffix = "";
  const ch = bare[pos];
  if (ch === '"' || ch === "'") {
    const close = findQuotedEnd(bare, pos, ch);
    if (close < 0) return null;
    value = strip(bare.slice(pos, close + 1));
    suffix = bare.slice(close + 1);
    if (suffix.trim() !== "" && !/^[ \t]+#/.test(suffix)) return null;
  } else {
    const raw = bare.slice(pos);
    const commentIdx = raw.search(/[ \t]+#/);
    const body = commentIdx >= 0 ? raw.slice(0, commentIdx) : raw;
    suffix = commentIdx >= 0 ? raw.slice(commentIdx) : "";
    const trimmed = body.trimEnd();
    if (!trimmed) return null;
    value = trimmed;
  }

  void indent;
  return { prefix: bare.slice(0, pos), key, value, isListItem, suffix };
}

function readOptionalKeyEnd(text: string, start: number): { colon: number; after: number } | null {
  const ch = text[start];
  if (ch === '"' || ch === "'") {
    const close = findQuotedEnd(text, start, ch);
    if (close < 0) return null;
    let i = close + 1;
    while (i < text.length && (text[i] === " " || text[i] === "\t")) i++;
    if (text[i] !== ":") return null;
    const colon = i;
    i++;
    if (i >= text.length || (text[i] !== " " && text[i] !== "\t")) return null;
    while (i < text.length && (text[i] === " " || text[i] === "\t")) i++;
    return { colon, after: i };
  }
  const sep = text.indexOf(": ", start);
  const sepTab = text.indexOf(":\t", start);
  const colon =
    sep < 0 ? sepTab : sepTab < 0 ? sep : Math.min(sep, sepTab);
  if (colon < 0) return null;
  let after = colon + 1;
  while (after < text.length && (text[after] === " " || text[after] === "\t")) after++;
  return { colon, after };
}

function findQuotedEnd(text: string, start: number, quoteChar: '"' | "'"): number {
  for (let i = start + 1; i < text.length; i++) {
    if (quoteChar === '"' && text[i] === "\\") {
      i++;
      continue;
    }
    if (quoteChar === "'" && text[i] === "'" && text[i + 1] === "'") {
      i++;
      continue;
    }
    if (text[i] === quoteChar) return i;
  }
  return -1;
}
