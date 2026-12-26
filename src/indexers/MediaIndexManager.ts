import {
  App,
  Notice,
  TFile,
  normalizePath as obsidianNormalizePath,
  parseYaml,
} from "obsidian";
import type { BibleBook } from "../core/types";
import type { BibleStudySettings } from "../core/settings";
import {
  readMediaAttachments,
  hasMediaEntry,
  addMediaEntry,
  removeMediaEntry,
  emptyMediaIndex,
  frontmatterOf,
  hasStartedFrontmatter,
  isFlowMapping,
  mediaKind,
  fallbackTitle,
  rewriteMediaPaths,
  sameFile,
  type MediaEntry,
  type MediaKind,
} from "../core/mediaIndex";
import { parseReference, formatRef } from "../core/referenceParser";
import { ensureFolder, findFile } from "../obsidian/vaultAccess";
import { verseKey } from "../core/mentionScanner";
import { failureNotice } from "../ui/failureNotice";

/**
 * Maintains the media index (by default _System/Medien/medien-index.md).
 *
 * The assignment in the index is stored as text ("1Mo 49:14"). On reading,
 * every key goes through the reference parser so that "1. Mose 49:14" or
 * "1. Mose 49,14" also match — hand-added entries should not fail merely
 * because they are written differently from ours.
 */

export interface MediaHit extends MediaEntry {
  kind: MediaKind;
  /** The resolved file in the vault, if present. */
  file: string;
  resolved: TFile | null;
  /** Where the entry came from. */
  source: "index" | "note";
  /**
   * The verse the entry is linked to — set when it is shown for a range of
   * verses (the references sidebar), so that unlinking it acts on that verse
   * and not on the first of the range.
   */
  verse?: number;
}

export class MediaIndexManager {
  /** Verse key in canonical form → entries. */
  private index = new Map<string, MediaEntry[]>();
  private loaded = false;

  constructor(
    private readonly app: App,
    private readonly settings: () => BibleStudySettings,
  ) {}

  /**
   * Running number of the load.
   *
   * Between `clear()` and the refill sits an `await`. Two runs overlapping
   * there both emptied and then both appended — every media entry then stood
   * twice in the study pane. The plugin triggered it itself: `linkMedium`
   * reloads after writing, and its own write fires `vault.on("modify")` at the
   * same time.
   */
  private loadRun = 0;
  private activeReload: Promise<void> | null = null;
  private pendingRenames = new Map<string, string>();
  private renameFlushPromise: Promise<void> | null = null;

  /**
   * Re-reads the index file.
   *
   * Collected into a store of its own and only adopted at the end — the same
   * route `VaultVerseIndexer.buildAll` already takes. If a newer `reload()`
   * overtakes this one, callers still wait until the newer pass finishes so
   * views never redraw against a pre-write index.
   */
  async reload(): Promise<void> {
    if (this.disposed) return;
    const run = ++this.loadRun;

    const task = (async () => {
      const file = this.indexFileRef();
      if (!file) {
        if (run === this.loadRun && !this.disposed) {
          this.index = new Map();
          this.loaded = true;
        }
        return;
      }

      let markdown: string;
      try {
        markdown = await this.app.vault.cachedRead(file);
      } catch (error) {
        console.warn(`[Bible Study Companion] Could not read media index ${file.path}:`, error);
        return;
      }
      if (run !== this.loadRun || this.disposed) return; // overtaken

      const raw = this.readFile(markdown);
      const updated = new Map<string, MediaEntry[]>();
      for (const [key, entries] of raw) {
        const canonical = this.canonicalise(key);
        if (!canonical) continue;
        updated.set(canonical, [...(updated.get(canonical) ?? []), ...entries]);
      }
      this.index = updated;
      this.loaded = true;
    })();

    this.activeReload = task;
    await task;
    // If a newer reload started while this one was in flight, wait for the latest
    // pass to settle before returning so callers see up-to-date data.
    while (this.activeReload !== null && this.activeReload !== task && !this.disposed) {
      const latest: Promise<void> = this.activeReload;
      await latest;
      if (this.activeReload === latest) break;
    }
  }

  /**
   * Disposed — a running load should throw its result away.
   *
   * `VaultVerseIndexer` has had this since the first review; the counterpart
   * was missing here, and `main.onunload` tore down only one of the two. That
   * was harmless only while this class holds nothing but a map — the asymmetry
   * invites a bug the moment more state arrives here.
   */
  private disposed = false;

  dispose(): void {
    this.disposed = true;
    // Advance it: a running pass recognises from this that it was overtaken,
    // and discards at its next checkpoint.
    this.loadRun++;
    this.activeReload = null;
    this.pendingRenames.clear();
    this.renameFlushPromise = null;
    this.index = new Map();
  }

  /** Is this file the media index? */
  isIndexFile(path: string): boolean {
    return (
      obsidianNormalizePath(path).normalize("NFC") ===
      obsidianNormalizePath(this.settings().mediaIndexPath).normalize("NFC")
    );
  }

  /**
   * The index file — looked up through both Unicode spellings.
   *
   * `getAbstractFileByPath` compares strings, and on macOS an umlaut sits
   * decomposed on disk, so lookup always goes through `findFile` (NFC & NFD).
   */
  private indexFileRef(): TFile | null {
    return findFile(this.app, obsidianNormalizePath(this.settings().mediaIndexPath));
  }

  /** Converts an arbitrarily written key into canonical form. */
  private canonicalise(key: string): string | null {
    const reference = parseReference(key);
    if (!reference || reference.startVerse === null) return null;
    return verseKey(reference.book, reference.chapter, reference.startVerse);
  }

  /**
   * Do two written keys mean the same verse?
   *
   * The core knows no book names; this answer comes from here. Without it a
   * `1Mo 49:14` created a second block beside a hand-written
   * `1. Mose 49,14` — on reading the two coincided again, and the file then
   * stood twice in the study pane.
   */
  private readonly sameVerse = (a: string, b: string): boolean => {
    if (a === b) return true;
    const left = this.canonicalise(a);
    return left !== null && left === this.canonicalise(b);
  };

  /**
   * Reads an index file's frontmatter.
   *
   * Deliberately `parseYaml` over the text just read and not the frontmatter
   * entry from the `metadataCache`: that one lags right after a write of our
   * own, which is exactly when this is read.
   *
   * A file that does not contain valid YAML yields an empty index — that is
   * the honest answer. When writing it counts as "nothing known", and the
   * validity check there prevents anything being built on it.
   */
  private readFile(markdown: string): Map<string, MediaEntry[]> {
    const yaml = frontmatterOf(markdown);
    if (yaml === null) return new Map();
    try {
      return readMediaAttachments(parseYaml(yaml));
    } catch {
      return new Map();
    }
  }

  /** A verse's media from the index file. */
  forVerse(book: BibleBook, chapter: number, verse: number): MediaHit[] {
    const entries = this.index.get(verseKey(book, chapter, verse)) ?? [];
    return entries.map((entry) => ({
      ...entry,
      kind: mediaKind(entry.file),
      resolved: this.resolve(entry.file),
      source: "index" as const,
    }));
  }

  /** The verses a file is linked to, in their canonical form. */
  versesOf(file: string): string[] {
    const verses: string[] = [];
    for (const [key, entries] of this.index) {
      if (entries.some((entry) => sameFile(entry.file, file))) verses.push(key);
    }
    return verses;
  }

  /**
   * A linked file was renamed or moved: its entries follow. The index holds paths
   * as text, which Obsidian's own link update does not reach; the entry would
   * otherwise say „nicht im Vault“ about a file that is there.
   *
   * Coalesced in a microtask so bulk folder renames (and settings path updates)
   * run in a single `vault.process` pass against the up-to-date index path.
   */
  followRename(from: string, to: string): Promise<void> {
    if (this.disposed || this.isIndexFile(to)) return Promise.resolve();
    this.pendingRenames.set(from, to);
    if (!this.renameFlushPromise) {
      this.renameFlushPromise = Promise.resolve()
        .then(() => this.flushPendingRenames())
        .finally(() => {
          this.renameFlushPromise = null;
        });
    }
    return this.renameFlushPromise;
  }

  private async flushPendingRenames(): Promise<void> {
    if (this.disposed || this.pendingRenames.size === 0) return;
    if (!this.loaded) {
      await this.reload();
      if (this.disposed) return;
    }

    const batch = new Map<string, string>();
    for (const [from, to] of this.pendingRenames) {
      if (!this.isIndexFile(to) && this.versesOf(from).length > 0) {
        batch.set(from, to);
      }
    }
    this.pendingRenames.clear();
    if (batch.size === 0) return;

    const indexFile = this.indexFileRef();
    if (!indexFile) return;

    const state: { objection: string | null } = { objection: null };
    try {
      await this.app.vault.process(indexFile, (text) => {
        state.objection = null;
        const result = rewriteMediaPaths(text, batch);
        if (result.text === text) return text;
        state.objection = this.staysReadableAfterRenames(text, result.text, batch);
        if (state.objection !== null) return text;
        return result.text;
      });
    } catch (error) {
      const [[firstFrom, firstTo]] = batch;
      const summary = batch.size === 1 ? firstFrom : `${batch.size} Mediendateien`;
      failureNotice(
        `${summary} wurde umbenannt, der Medien-Index zeigt aber noch auf den alten Namen.`,
        error,
        `Bitte in ${indexFile.path} von Hand auf ${firstTo} ändern.`,
      );
      return;
    }
    if (state.objection !== null) {
      const [[firstFrom, firstTo]] = batch;
      new Notice(
        `${indexFile.path} wurde nicht geändert.\n${state.objection}\n` +
          `Bitte den Pfad ${firstFrom} von Hand auf ${firstTo} ändern.`,
        0,
      );
      return;
    }
    await this.reload();
  }

  /**
   * Resolves a file reference.
   *
   * The index may hold a full vault path or just the filename, the way
   * Obsidian writes it in `![[…]]`. Both are meant to work.
   */
  resolve(reference: string, startingFrom = ""): TFile | null {
    const direct = findFile(this.app, obsidianNormalizePath(reference));
    if (direct) return direct;
    return this.app.metadataCache.getFirstLinkpathDest(reference, startingFrom);
  }

  /**
   * Enters a file against a verse.
   *
   * Creates the file and folder if needed. Existing entries stay untouched —
   * writing happens by insertion, not by rebuilding.
   */
  async linkMedium(
    book: BibleBook,
    chapter: number,
    verse: number,
    file: TFile,
    title?: string,
  ): Promise<boolean> {
    if (this.disposed) return false;
    const settings = this.settings();
    const path = obsidianNormalizePath(settings.mediaIndexPath);

    try {
      await ensureFolder(this.app, path.split("/").slice(0, -1).join("/"));
    } catch (error) {
      failureNotice("Der Ordner für den Medien-Index konnte nicht angelegt werden. Es wurde nichts verknüpft.", error, "Prüfe den Pfad in den Einstellungen und ob der Vault beschreibbar ist.");
      return false;
    }
    if (this.disposed) return false;

    let indexFileRef = this.indexFileRef();
    if (!indexFileRef) {
      // Caught because `create` fails on a file that does exist under a
      // different spelling or concurrent creation — retry lookup before giving up.
      try {
        indexFileRef = await this.app.vault.create(path, emptyMediaIndex());
      } catch (error) {
        const retryRef = this.indexFileRef();
        if (retryRef) {
          indexFileRef = retryRef;
        } else {
          failureNotice(`${path} konnte nicht angelegt werden. Es wurde nichts verknüpft.`, error, "Prüfe den Pfad des Medien-Index in den Einstellungen.");
          return false;
        }
      }
    }
    if (this.disposed) return false;

    // The key is written in the short, readable form.
    const key = formatRef(
      { book, chapter, startVerse: verse, endVerse: verse },
      true,
    );

    // Read, insert and write in one go: between a `read` and a `modify` sits
    // an `await`, and a change from outside would be lost in that gap. The
    // file is explicitly meant for hand editing and may be open in a tab.
    type Outcome = "written" | "already" | "unsafe";
    let outcome = "written" as Outcome;
    let reason = "";

    const insert = (before: string): string => {
      outcome = "written";
      reason = "";
      const alreadyThere = this.readFile(before);
      const after = addMediaEntry(
        before,
        alreadyThere,
        key,
        file.path,
        title ?? fallbackTitle(file.path),
        this.sameVerse,
      );

      if (after === before) {
        // Two reasons are possible: the entry is already there, or the
        // inserter backed away from a form it cannot handle. Those must be
        // told apart — otherwise the plugin reports „already verknüpft“ where
        // in truth nothing was written.
        if (hasMediaEntry(alreadyThere, key, file.path, this.sameVerse)) {
          outcome = "already";
        } else {
          outcome = "unsafe";
          reason = hasStartedFrontmatter(before)
            ? "Die Datei beginnt mit `---`, schliesst die Frontmatter aber nicht " +
              "wieder ab. Erst das fehlende `---` ergänzen."
            : isFlowMapping(before)
              ? "Rechts von `media_attachments:` steht ein Wert in derselben Zeile. " +
                "Darunter lässt sich nichts einrücken."
              : "Der Einfüger kommt mit dieser Form nicht zurecht — die Versschlüssel " +
                "brauchen zwei bis vier Leerzeichen Einrückung.";
        }
        return before;
      }

      // The inserter works line by line so that comments and custom fields
      // survive. The price: on hand-written special forms it can produce
      // invalid YAML. Better to write nothing than to make the file's
      // frontmatter unreadable.
      const objection = this.staysReadable(before, after, { kind: "added", key, file: file.path });
      if (objection !== null) {
        outcome = "unsafe";
        reason = objection;
        return before;
      }

      return after;
    };
    // Called from clicks and drops through `void`: an error has to be said here (C8).
    try {
      await this.app.vault.process(indexFileRef, insert);
    } catch (error) {
      failureNotice(`${path} konnte nicht geschrieben werden. Es wurde nichts verknüpft.`, error, "Noch einmal versuchen.");
      return false;
    }

    if (outcome === "already") {
      new Notice("Diese Datei ist mit dem Vers bereits verknüpft.");
      return false;
    }
    if (outcome === "unsafe") {
      // The reason belongs with it. "Has a form the inserter cannot handle"
      // does not tell the user which line to look at.
      new Notice(
        `${path} wurde nicht geändert.\n${reason}\n` +
          `Bitte den Eintrag von Hand ergänzen:\n  "${key}":\n    - file: "${file.path}"`,
        0,
      );
      return false;
    }

    await this.reload();
    new Notice(`${file.basename} mit ${key} verknüpft.`);
    return true;
  }

  /**
   * Unlinks a media file from a verse.
   *
   * The media file itself is not deleted; only the entry is removed from the
   * index file — and only if the result passes the check that linking passes
   * too. Three answers, because „false“ used to mean all of: already gone, not
   * possible, no index:
   *
   * - `"removed"`: written, and the index is reloaded.
   * - `"absent"`: the reader does not see the entry (removed by hand or by a
   *   sync since the view drew). Nothing to write, and nothing went wrong.
   * - `"unsafe"`: the entry is there but cannot be taken out safely. Nothing is
   *   written and the notice says which entry to remove by hand.
   */
  async remove(
    book: BibleBook,
    chapter: number,
    verse: number,
    filePath: string,
  ): Promise<"removed" | "absent" | "unsafe"> {
    if (this.disposed) return "absent";
    const indexFileRef = this.indexFileRef();
    if (!indexFileRef) return "absent";

    const key = formatRef(
      { book, chapter, startVerse: verse, endVerse: verse },
      true,
    );
    // Assigned inside the callback below; the cast keeps the comparisons after
    // it from being narrowed to the initial value.
    let outcome = "absent" as "removed" | "absent" | "unsafe";
    let reason = "";

    await this.app.vault.process(indexFileRef, (before) => {
      outcome = "absent";
      reason = "";
      const alreadyThere = this.readFile(before);
      if (!hasMediaEntry(alreadyThere, key, filePath, this.sameVerse)) {
        outcome = "absent";
        return before;
      }

      const after = removeMediaEntry(before, alreadyThere, key, filePath, this.sameVerse);
      if (after === before) {
        outcome = "unsafe";
        reason = "Der Eintrag steht in einer Form, die sich zeilenweise nicht sicher entfernen lässt.";
        return before;
      }

      const objection = this.staysReadable(before, after, { kind: "removed", key, file: filePath });
      if (objection !== null) {
        outcome = "unsafe";
        reason = objection;
        return before;
      }

      outcome = "removed";
      return after;
    });

    if (outcome === "unsafe") {
      new Notice(
        `${obsidianNormalizePath(this.settings().mediaIndexPath)} wurde nicht geändert.\n${reason}\n` +
          `Bitte den Eintrag von Hand entfernen:\n  "${key}": … file: "${filePath}"`,
        0,
      );
      return "unsafe";
    }
    if (outcome === "removed") await this.reload();
    return outcome;
  }

  /**
   * Is the file still readable after the insertion — and is everything still
   * in it?
   *
   * Checked with Obsidian's own YAML parser, not with the rules the inserter
   * works by. A checker that confirms its own writer only confirms that both
   * share the same misconception.
   *
   * Three conditions, for insertion and removal alike. The objection comes
   * back in plain words so the notice can say which line the user should look
   * at — `null` when everything is in order:
   *
   * 1. The frontmatter is valid YAML again.
   * 2. The change is there: the new entry is in it — or the removed one is out.
   * 3. **Nothing else that stood there before has vanished** — neither a media
   *    entry nor someone else's frontmatter field. Without that, a change
   *    would pass that is readable and has the wanted effect but has wiped out
   *    something beside it.
   */
  private staysReadable(
    before: string,
    after: string,
    change: { kind: "added" | "removed"; key: string; file: string },
  ): string | null {
    const yaml = frontmatterOf(after);
    if (yaml === null) return "Die Datei hätte danach gar keine Frontmatter mehr.";

    let parsedYaml: unknown;
    try {
      parsedYaml = parseYaml(yaml);
    } catch (error) {
      const firstLine = String(error).split("\n")[0];
      return `Die Frontmatter wäre danach kein gültiges YAML mehr: ${firstLine}`;
    }
    if (!parsedYaml || typeof parsedYaml !== "object" || Array.isArray(parsedYaml)) {
      return "Die Frontmatter wäre danach keine Abbildung mehr.";
    }

    const afterEntries = readMediaAttachments(parsedYaml);
    const isThere = hasMediaEntry(afterEntries, change.key, change.file, this.sameVerse);
    if (change.kind === "added" && !isThere) {
      return "Der neue Eintrag stünde danach nicht im Index.";
    }
    if (change.kind === "removed" && isThere) {
      return `Der Eintrag ${change.file} stünde danach noch im Index.`;
    }

    for (const [existingKey, entries] of this.readFile(before)) {
      for (const entry of entries) {
        // The one that was taken out on purpose is not supposed to be there.
        if (
          change.kind === "removed" &&
          sameFile(entry.file, change.file) &&
          this.sameVerse(existingKey, change.key)
        ) {
          continue;
        }
        if (!hasMediaEntry(afterEntries, existingKey, entry.file, this.sameVerse)) {
          return `Der vorhandene Eintrag ${entry.file} unter "${existingKey}" wäre verschwunden.`;
        }
      }
    }

    const yamlBefore = frontmatterOf(before);
    if (yamlBefore !== null) {
      let previous: unknown;
      try {
        previous = parseYaml(yamlBefore);
      } catch {
        // If the frontmatter was already unreadable, there is nothing to preserve.
        return null;
      }
      if (previous && typeof previous === "object" && !Array.isArray(previous)) {
        const fieldsAfter = parsedYaml as Record<string, unknown>;
        for (const field of Object.keys(previous)) {
          if (field === "media_attachments") continue;
          if (!(field in fieldsAfter)) return `Das Frontmatter-Feld "${field}" wäre verschwunden.`;
        }
      }
    }

    return null;
  }

  private staysReadableAfterRenames(
    before: string,
    after: string,
    moves: ReadonlyMap<string, string>,
  ): string | null {
    const yaml = frontmatterOf(after);
    if (yaml === null) return "Die Datei hätte danach gar keine Frontmatter mehr.";
    let parsedAfter: unknown;
    try {
      parsedAfter = parseYaml(yaml);
    } catch (error) {
      return `Die Frontmatter wäre danach kein gültiges YAML mehr: ${String(error).split("\n")[0]}`;
    }
    if (!parsedAfter || typeof parsedAfter !== "object" || Array.isArray(parsedAfter)) {
      return "Die Frontmatter wäre danach keine Abbildung mehr.";
    }
    const afterEntries = readMediaAttachments(parsedAfter);
    const renameTarget = (existingPath: string): string => {
      for (const [from, to] of moves) {
        if (sameFile(existingPath, from)) return to;
      }
      return existingPath;
    };
    for (const [existingKey, entries] of this.readFile(before)) {
      for (const entry of entries) {
        const expected = renameTarget(entry.file);
        if (!hasMediaEntry(afterEntries, existingKey, expected, this.sameVerse)) {
          return `Der Eintrag ${expected} unter "${existingKey}" wäre danach nicht vorhanden.`;
        }
      }
    }
    const yamlBefore = frontmatterOf(before);
    if (yamlBefore !== null) {
      try {
        const previous: unknown = parseYaml(yamlBefore);
        if (previous && typeof previous === "object" && !Array.isArray(previous)) {
          const fieldsAfter = parsedAfter as Record<string, unknown>;
          for (const field of Object.keys(previous)) {
            if (field === "media_attachments") continue;
            if (!(field in fieldsAfter)) return `Das Frontmatter-Feld "${field}" wäre verschwunden.`;
          }
        }
      } catch {
        // Ignore previously unreadable frontmatter.
      }
    }
    return null;
  }
}
