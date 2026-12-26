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
/** Slice budget before yielding to the UI thread during vault-wide passes. */
const MIGRATION_SLICE_MS = 12;
/** Stop aborting through a vault after consecutive write errors (e.g. read-only FS). */
const MAX_CONSECUTIVE_WRITE_FAILURES = 5;

export interface MigrationFailure {
  path: string;
  error: unknown;
}

export interface MigrationResult {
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
  /** Files that failed with an I/O or runtime error during `vault.process` (omitted when empty). */
  failed?: MigrationFailure[];
}

/** Shared lock preventing concurrent vault-wide rewrite passes from colliding. */
let vaultMigrationLocked = false;

export function tryAcquireVaultMigrationLock(): boolean {
  if (vaultMigrationLocked) return false;
  vaultMigrationLocked = true;
  return true;
}

export function releaseVaultMigrationLock(): void {
  vaultMigrationLocked = false;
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
  let sliceStart = performance.now();

  for (const file of files) {
    // cachedRead: this is only looking. It is read again in a moment, and
    // bindingly, in applyPipeMigration.
    let content: string;
    try {
      content = await app.vault.cachedRead(file);
    } catch (error) {
      // Unreadable (not downloaded, deleted meanwhile): log and leave out of the scan.
      console.warn(`[Bible Study Companion] Could not read ${file.path} during vault scan:`, error);
      continue;
    }
    const { replacements, conversions } = rewrite(content);
    if (replacements > 0) {
      affected.push({ path: file.path, writtenCount: replacements });
      total += replacements;
      for (const change of conversions ?? []) {
        if (examples.length >= EXAMPLE_COUNT) break;
        examples.push({ path: file.path, line: change.line, original: change.original, replacement: change.replacement });
      }
    }
    if (performance.now() - sliceStart >= MIGRATION_SLICE_MS) {
      await new Promise((resolve) => window.setTimeout(resolve, 0));
      sliceStart = performance.now();
    }
  }

  return { affected, total, examples };
}

/**
 * Writes a pass — each file separately and against its current state.
 *
 * It deliberately does *not* abort when a file has changed. The changes are
 * independent of one another; a note somebody else has touched meanwhile is
 * skipped and reported, and the rest are done. Repeated I/O write failures are
 * recorded separately and stop the pass early.
 */
async function applyMigration(app: App, scan: MigrationScan, rewrite: Rewrite): Promise<MigrationResult> {
  let written = 0;
  let files = 0;
  const skipped: string[] = [];
  const failed: MigrationFailure[] = [];
  let consecutiveFailures = 0;
  let sliceStart = performance.now();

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
      consecutiveFailures = 0;
    } catch (error) {
      console.warn(`[Bible Study Companion] Failed to update ${hit.path}:`, error);
      failed.push({ path: hit.path, error });
      consecutiveFailures++;
      if (consecutiveFailures >= MAX_CONSECUTIVE_WRITE_FAILURES) break;
      continue;
    }

    if (writtenCount === 0) {
      // Formatted from elsewhere meanwhile, or the link is gone.
      skipped.push(hit.path);
      continue;
    }

    written += writtenCount;
    files++;
    if (performance.now() - sliceStart >= MIGRATION_SLICE_MS) {
      await new Promise((resolve) => window.setTimeout(resolve, 0));
      sliceStart = performance.now();
    }
  }

  return failed.length > 0 ? { written, files, skipped, failed } : { written, files, skipped };
}
