import { App, TFile } from "obsidian";
import { addPipesToMarkdown } from "../core/pipeMigration";
import { isInsideBibleFolder } from "../core/pathResolver";

/**
 * The vault-wide pass for „Bibelstellen mit Pipe-Aliasen versehen“.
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
 * The same idea as in `highlightWriter.changeVerseHighlight`, only without an
 * expected wording: here the change hangs off no position that came from a
 * view. `addPipesToMarkdown` finds its own places.
 */

export interface MigrationFund {
  path: string;
  /** How many links were found while checking — for the prompt only. */
  replacements2: number;
}

export interface MigrationScan {
  affected: MigrationFund[];
  /** Total across all files, as of the check. */
  total: number;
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
}

/**
 * Looks for notes with scripture links that have no pipe alias.
 *
 * The Bible folder stays out of it: its navigation lines are deliberately
 * written without an alias, and they should stay that way.
 */
export async function scanVaultForPipes(
  app: App,
  bibleFolder: string,
): Promise<MigrationScan> {
  const files = app.vault
    .getMarkdownFiles()
    .filter((file) => !isInsideBibleFolder(file.path, bibleFolder));

  const affected: MigrationFund[] = [];
  let total = 0;

  for (const file of files) {
    // cachedRead: this is only looking. It is read again in a moment, and
    // bindingly, in applyPipeMigration.
    const content = await app.vault.cachedRead(file);
    const { replacements } = addPipesToMarkdown(content);
    if (replacements === 0) continue;
    affected.push({ path: file.path, replacements2: replacements });
    total += replacements;
  }

  return { affected, total };
}

/**
 * Writes the aliases — each file separately and against its current state.
 *
 * It deliberately does *not* abort when a file has changed. The changes are
 * independent of one another; a note somebody else has touched meanwhile is
 * skipped and reported, and the rest are done.
 */
export async function applyPipeMigration(
  app: App,
  scan: MigrationScan,
): Promise<MigrationResult> {
  let written = 0;
  let files = 0;
  const skipped: string[] = [];

  for (const hit of scan.affected) {
    const file = app.vault.getAbstractFileByPath(hit.path);
    if (!(file instanceof TFile)) {
      // Deleted or renamed between the check and the confirmation.
      skipped.push(hit.path);
      continue;
    }

    let replacements2 = 0;
    await app.vault.process(file, (current) => {
      // Recomputed, on the wording now in the file.
      const { updated, replacements } = addPipesToMarkdown(current);
      replacements2 = replacements;
      if (replacements === 0) return current;
      return updated;
    });

    if (replacements2 === 0) {
      // Formatted from elsewhere meanwhile, or the link is gone.
      skipped.push(hit.path);
      continue;
    }

    written += replacements2;
    files++;
  }

  return { written, files, skipped };
}
