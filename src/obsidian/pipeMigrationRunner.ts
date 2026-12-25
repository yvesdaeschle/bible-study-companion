import { App } from "obsidian";
import { addPipesToMarkdown } from "../core/pipeMigration";
import { isInsideBibleFolder, isInsideExcludedFolder } from "../core/pathResolver";
import { convertMentionsToWikiLinks, type LinkConversion } from "../core/wikiLinkConversion";
import { findFile } from "./vaultAccess";

/**
 * The vault-wide passes that rewrite notes: „Bibelstellen-Links mit Kurznamen
 * versehen“ and „Bibelstellen in Wiki-Links umwandeln“. Both run the same
 * way; only what they change differs (`Rewrite`).
 *
 * Two things set it apart from the version that used to sit in main.ts, and
 * both are why this file exists.
 *
 * 1. **Checking reads the cache, not the disk.** `vault.read` used to stand
 *    here — a real read for *every* note in the vault, before the prompt was
 *    even on screen. With a few thousand notes Obsidian stalls on it.
 *    `cachedRead` is meant for exactly this case: read to look, not to write.
 *
 * 2. **Writing goes against the current state, not the checked one.** Before,
 *    the new content was computed while checking, held in a list and written
 *    out with `vault.modify` after confirmation. Any amount of time passes
 *    between the question and the click — sync, a second window, the user
 *    themselves. Whatever was written into a note in that gap was gone
 *    afterwards, with no notice.
 *
 *    So only the *path* travels through the prompt. The computation is done
 *    again, inside `vault.process`, on the wording actually in the file at
 *    that moment. The callback stays synchronous — nothing may sit in
 *    between, or the lock is worth nothing.
 *
 * The change hangs off no position that came from a view:
 * `addPipesToMarkdown` finds its own places.
 */

interface MigrationHit {
  path: string;
  /** How many links were found while checking — for the prompt only. */
  writtenCount: number;
}

/** One change for the preview in the prompt. */
export interface MigrationExample {
  path: string;
  line: number;
  original: string;
  replacement: string;
}

export interface MigrationScan {
  affected: MigrationHit[];
  /** Total across all files, as of the check. */
  total: number;
  /** The first few changes, for the preview — only where the pass can name them. */
  examples?: MigrationExample[];
}

/** What a pass does to one note's text. Pure: it is run again when writing. */
type Rewrite = (content: string) => {
  updated: string;
  replacements: number;
  conversions?: LinkConversion[];
};

/** How many changes the prompt previews. */
const EXAMPLE_COUNT = 5;

interface MigrationResult {
  /** Replacements actually written. */
  written: number;
  /** Files something was written into. */
  files: number;
  /**
   * Files that were skipped: deleted, already formatted meanwhile, or changed
   * from outside. The user is told — silently doing less than announced would
   * be worse than the notice.
   */
  skipped: string[];
}

/**
 * Looks for notes with scripture links that have no pipe alias.
 *
 * The Bible folder and excluded folders stay out of it: navigation lines in
 * Bible chapter files are deliberately written without an alias, and excluded
 * folders should stay untouched.
 */
export function scanVaultForPipes(
  app: App,
  foldersOrBibleFolder: string | ConversionFolders,
): Promise<MigrationScan> {
  const folders: ConversionFolders =
    typeof foldersOrBibleFolder === "string"
      ? { bibleFolder: foldersOrBibleFolder, excludedFolders: [] }
      : foldersOrBibleFolder;
  return scanVault(app, (path) => isConvertibleNote(path, folders), addPipesToMarkdown);
}

/** Writes the aliases; see `applyMigration`. */
export function applyPipeMigration(app: App, scan: MigrationScan): Promise<MigrationResult> {
  return applyMigration(app, scan, addPipesToMarkdown);
}

/** The folders the wiki-link conversion stays out of. */
export interface ConversionFolders {
  bibleFolder: string;
  /** Kept out of the mention search, so out of this too. */
  excludedFolders: string[];
}

/** May the wiki-link conversion touch this note? */
export function isConvertibleNote(path: string, folders: ConversionFolders): boolean {
  if (isInsideBibleFolder(path, folders.bibleFolder)) return false;
  return !isInsideExcludedFolder(path, folders.excludedFolders);
}

/** Looks for references in running text that are not yet links. */
export function scanVaultForWikiLinks(app: App, folders: ConversionFolders): Promise<MigrationScan> {
  return scanVault(app, (path) => isConvertibleNote(path, folders), convertMentionsToWikiLinks);
}

/** Writes the wiki links; see `applyMigration`. */
export function applyWikiLinkConversion(app: App, scan: MigrationScan): Promise<MigrationResult> {
  return applyMigration(app, scan, convertMentionsToWikiLinks);
}

async function scanVault(app: App, include: (path: string) => boolean, rewrite: Rewrite): Promise<MigrationScan> {
  const files = app.vault.getMarkdownFiles().filter((file) => include(file.path));

  const affected: MigrationHit[] = [];
  const examples: MigrationExample[] = [];
  let total = 0;

  for (const file of files) {
    // cachedRead: this is only looking. It is read again in a moment, and
    // bindingly, in applyPipeMigration.
    let content: string;
    try {
      content = await app.vault.cachedRead(file);
    } catch {
      // Unreadable (not downloaded, deleted meanwhile): leave it out of the scan.
      continue;
    }
    const { replacements, conversions } = rewrite(content);
    if (replacements === 0) continue;
    affected.push({ path: file.path, writtenCount: replacements });
    total += replacements;
    for (const change of conversions ?? []) {
      if (examples.length >= EXAMPLE_COUNT) break;
      examples.push({ path: file.path, line: change.line, original: change.original, replacement: change.replacement });
    }
  }

  return { affected, total, examples };
}

/**
 * Writes a pass — each file separately and against its current state.
 *
 * It deliberately does *not* abort when a file has changed. The changes are
 * independent of one another; a note somebody else has touched meanwhile is
 * skipped and reported, and the rest are done.
 */
async function applyMigration(app: App, scan: MigrationScan, rewrite: Rewrite): Promise<MigrationResult> {
  let written = 0;
  let files = 0;
  const skipped: string[] = [];

  for (const hit of scan.affected) {
    const file = findFile(app, hit.path);
    if (!file) {
      // Deleted or renamed between the check and the confirmation.
      skipped.push(hit.path);
      continue;
    }

    let writtenCount = 0;
    try {
      await app.vault.process(file, (current) => {
        // Recomputed, on the wording now in the file.
        const { updated, replacements } = rewrite(current);
        writtenCount = replacements;
        if (replacements === 0) return current;
        return updated;
      });
    } catch {
      // Deleted or locked meanwhile: skipped and reported, the rest carries on.
      skipped.push(hit.path);
      continue;
    }

    if (writtenCount === 0) {
      // Formatted from elsewhere meanwhile, or the link is gone.
      skipped.push(hit.path);
      continue;
    }

    written += writtenCount;
    files++;
  }

  return { written, files, skipped };
}
