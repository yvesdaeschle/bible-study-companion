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
  istFlussAbbildung,
  mediaKind,
  fallbackTitle,
  type MediaEntry,
  type MediaKind,
} from "../core/mediaIndex";
import { parseReference, formatRef } from "../core/referenceParser";
import { ensureFolder, findFile } from "../obsidian/vaultAccess";
import { verseKey } from "../core/mentionScanner";

/**
 * Maintains Resources/Bibel/Medien/media-index.md.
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
}

export class MediaIndexManager {
  /** Verse key in canonical form → entries. */
  private index = new Map<string, MediaEntry[]>();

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

  /**
   * Re-reads the index file.
   *
   * Collected into a store of its own and only adopted at the end — the same
   * route `VaultVerseIndexer.buildAll` already takes.
   */
  async reload(): Promise<void> {
    if (this.disposed) return;
    const run = ++this.loadRun;

    const file = this.indexFile2();
    if (!file) {
      if (run === this.loadRun) this.index = new Map();
      return;
    }

    const raw = this.readFile(await this.app.vault.cachedRead(file));
    if (run !== this.loadRun || this.disposed) return; // überholt

    const updated = new Map<string, MediaEntry[]>();
    for (const [key, entries] of raw) {
      const kanonisch = this.kanonisiere(key);
      if (!kanonisch) continue;
      updated.set(kanonisch, [...(updated.get(kanonisch) ?? []), ...entries]);
    }
    this.index = updated;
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
    this.index = new Map();
  }

  /** Is this file the media index? */
  isIndexFile(path: string): boolean {
    return obsidianNormalizePath(path) === obsidianNormalizePath(this.settings().mediaIndexPath);
  }

  /**
   * The index file — looked up through both Unicode spellings.
   *
   * `getAbstractFileByPath` compares strings, and on macOS an umlaut sits
   * decomposed on disk. That is exactly what `findFile` is for, and
   * `noteManager` even uses `pathVariants` for its collision check; this was
   * the one remaining direct lookup. With the default
   * `Resources/Bibel/Medien/media-index.md` it was harmless — there is no
   * umlaut in it. Move the index to a path with one and `indexFile2()` no
   * longer found the existing file, so `linkMedium` ran into a `vault.create`
   * on a path that already exists.
   */
  private indexFile2(): TFile | null {
    return findFile(this.app, obsidianNormalizePath(this.settings().mediaIndexPath));
  }

  /** Converts an arbitrarily written key into canonical form. */
  private kanonisiere(key: string): string | null {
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
    const left = this.kanonisiere(a);
    return left !== null && left === this.kanonisiere(b);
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

  /**
   * Resolves a file reference.
   *
   * The index may hold a full vault path or just the filename, the way
   * Obsidian writes it in `![[…]]`. Both are meant to work.
   */
  resolve(verweis: string, startingFrom = ""): TFile | null {
    const direkt = findFile(this.app, obsidianNormalizePath(verweis));
    if (direkt) return direkt;
    return this.app.metadataCache.getFirstLinkpathDest(verweis, startingFrom);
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
    const settings = this.settings();
    const path = obsidianNormalizePath(settings.mediaIndexPath);

    try {
      await ensureFolder(this.app, path.split("/").slice(0, -1).join("/"));
    } catch (error) {
      new Notice(String(error));
      return false;
    }

    let indexFile2 = this.indexFile2();
    if (!indexFile2) {
      // Caught because `create` fails on a file that does exist under a
      // different spelling — and because an exception thrown here would
      // otherwise propagate right up into the "Datei hinzufügen" click.
      try {
        indexFile2 = await this.app.vault.create(path, emptyMediaIndex());
      } catch (error) {
        new Notice(`${path} konnte nicht angelegt werden: ${String(error)}`);
        return false;
      }
    }

    // The key is written in the short, readable form.
    const key = formatRef(
      { book, chapter, startVerse: verse, endVerse: verse },
      true,
    );

    // Read, insert and write in one go: between a `read` and a `modify` sits
    // an `await`, and a change from outside would be lost in that gap. The
    // file is explicitly meant for hand editing and may be open in a tab.
    type Outcome = "geschrieben" | "vorhanden" | "unsicher";
    let zustand = "geschrieben" as Outcome;
    let reason = "";

    await this.app.vault.process(indexFile2, (before) => {
      const bereitsDa = this.readFile(before);
      const after = addMediaEntry(
        before,
        bereitsDa,
        key,
        file.path,
        title ?? fallbackTitle(file.path),
        this.sameVerse,
      );

      if (after === before) {
        // Two reasons are possible: the entry is already there, or the
        // inserter backed away from a form it cannot handle. Those must be
        // told apart — otherwise the plugin reports „bereits verknüpft“ where
        // in truth nothing was written.
        if (hasMediaEntry(bereitsDa, key, file.path, this.sameVerse)) {
          zustand = "vorhanden";
        } else {
          zustand = "unsicher";
          reason = hasStartedFrontmatter(before)
            ? "Die Datei beginnt mit `---`, schliesst die Frontmatter aber nicht " +
              "wieder ab. Erst das fehlende `---` ergänzen."
            : istFlussAbbildung(before)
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
      const einwand = this.staysReadable(before, after, key, file.path);
      if (einwand !== null) {
        zustand = "unsicher";
        reason = einwand;
        return before;
      }

      return after;
    });

    if (zustand === "vorhanden") {
      new Notice("Diese Datei ist mit dem Vers bereits verknüpft.");
      return false;
    }
    if (zustand === "unsicher") {
      // The reason belongs with it. "Has a form the inserter cannot handle"
      // does not tell the user which line to look at.
      new Notice(
        `${path} wurde nicht geändert.\n${reason}\n` +
          `Bitte den Eintrag von Hand ergänzen:\n  "${key}":\n    - file: "${file.path}"`,
        12000,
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
   * index file.
   */
  async remove(
    book: BibleBook,
    chapter: number,
    verse: number,
    filePath: string,
  ): Promise<boolean> {
    const indexFile2 = this.indexFile2();
    if (!indexFile2) return false;

    const key = formatRef(
      { book, chapter, startVerse: verse, endVerse: verse },
      true,
    );
    let changedPaths = false;

    await this.app.vault.process(indexFile2, (before) => {
      const bereitsDa = this.readFile(before);
      const after = removeMediaEntry(
        before,
        bereitsDa,
        key,
        filePath,
        this.sameVerse,
      );

      if (after === before) return before;

      changedPaths = true;
      return after;
    });

    if (changedPaths) {
      await this.reload();
      return true;
    }
    return false;
  }

  /**
   * Is the file still readable after the insertion — and is everything still
   * in it?
   *
   * Checked with Obsidian's own YAML parser, not with the rules the inserter
   * works by. A checker that confirms its own writer only confirms that both
   * share the same misconception.
   *
   * Three conditions, and the last two were missing. The objection comes back
   * in plain words so the notice can say which line the user should look at —
   * `null` when everything is in order:
   *
   * 1. The frontmatter is valid YAML again.
   * 2. The new entry is in it.
   * 3. **Nothing that stood there before has vanished** — neither a media
   *    entry nor someone else's frontmatter field. Without that, an insertion
   *    would pass that is readable and contains the new entry but has wiped
   *    out something beside it.
   */
  private staysReadable(
    before: string,
    after: string,
    key: string,
    file: string,
  ): string | null {
    const yaml = frontmatterOf(after);
    if (yaml === null) return "Die Datei hätte danach gar keine Frontmatter mehr.";

    let readBack: unknown;
    try {
      readBack = parseYaml(yaml);
    } catch (error) {
      const erste = String(error).split("\n")[0];
      return `Die Frontmatter wäre danach kein gültiges YAML mehr: ${erste}`;
    }
    if (!readBack || typeof readBack !== "object" || Array.isArray(readBack)) {
      return "Die Frontmatter wäre danach keine Abbildung mehr.";
    }

    const danach = readMediaAttachments(readBack);
    if (!hasMediaEntry(danach, key, file, this.sameVerse)) {
      return "Der neue Eintrag stünde danach nicht im Index.";
    }

    for (const [vorhandener, entries] of this.readFile(before)) {
      for (const entry of entries) {
        if (!hasMediaEntry(danach, vorhandener, entry.file, this.sameVerse)) {
          return `Der vorhandene Eintrag ${entry.file} unter "${vorhandener}" wäre verschwunden.`;
        }
      }
    }

    const vorherYaml = frontmatterOf(before);
    if (vorherYaml !== null) {
      let previous: unknown;
      try {
        previous = parseYaml(vorherYaml);
      } catch {
        // If the frontmatter was already unreadable, there is nothing to preserve.
        return null;
      }
      if (previous && typeof previous === "object" && !Array.isArray(previous)) {
        const felderDanach = readBack as Record<string, unknown>;
        for (const field of Object.keys(previous as Record<string, unknown>)) {
          if (field === "media_attachments") continue;
          if (!(field in felderDanach)) return `Das Frontmatter-Feld "${field}" wäre verschwunden.`;
        }
      }
    }

    return null;
  }
}
