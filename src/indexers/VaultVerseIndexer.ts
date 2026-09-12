import { App, TFile, type EventRef } from "obsidian";
import type { BibleBook } from "../core/types";
import type { BibleStudySettings } from "../core/settings";
import { findMentions, mentionKeys, verseKey, type Mention } from "../core/mentionScanner";
import { extractSnippet, type Snippet } from "../core/snippetExtractor";
import {
  isInsideBibleFolder,
  isInsideExcludedFolder,
  normalizePath,
} from "../core/pathResolver";
import { parseReference } from "../core/referenceParser";
import { parseNoteFileName } from "../core/noteNaming";

/**
 * Records which note mentions which verse.
 *
 * The build runs once at startup and after that only for the file that
 * changed. A full pass over the vault on every keystroke would soon be
 * noticeable as the number of notes grows.
 *
 * Bible files stay out of it — otherwise every verse would quote itself
 * through its chapter's navigation line.
 */

/**
 * The path an entry came into the index under.
 *
 * Not the same as `file.path`: Obsidian renames the TFile instance in place,
 * and the `rename` callback only gets the old path as its second argument.
 * Comparing against `file.path` while cleaning up finds nothing after a
 * rename — the old entries stayed put, the file was entered a second time
 * beside them, and the badge showed 4 instead of 2.
 *
 * `file` is still the live instance: for opening and displaying you want the
 * new path. Only the cleanup goes through `sourcePath`.
 */
interface Herkunft {
  sourcePath: string;
}

export interface MentionHit extends Herkunft {
  file: TFile;
  mention: Mention;
  snippet: Snippet;
}

export interface VerseNoteHit extends Herkunft {
  file: TFile;
  /** The highlight's wording from the frontmatter, if present. */
  highlight?: string;
}

export class VaultVerseIndexer {
  /** Verse key → mentions in ordinary notes. */
  private mentions = new Map<string, MentionHit[]>();
  /** Verse key → the plugin's own verse notes. */
  private notes = new Map<string, VerseNoteHit[]>();
  /** File → verse keys, so a change can clean up precisely. */
  private fileKeys = new Map<string, string[]>();

  private pendingTimer: number | null = null;
  /**
   * Running number of the full build.
   *
   * `buildAll` empties the maps and refills them in a loop with `await`. Two
   * overlapping runs — `onLayoutReady` and the debounced rebuild after a path
   * change, say — did not cancel each other out but both entered their
   * results: every mention then stood twice in the index, and the badge beside
   * the verse number showed 4 instead of 2.
   */
  private buildRun = 0;
  private changedPaths = new Set<string>();
  /**
   * Listeners for index changes.
   *
   * A set, not a single callback: the Bible view can be opened more than once
   * — in the sidebar and in a tab, say. With only one slot, just the most
   * recently opened one would hear about it.
   */
  private listeners = new Set<() => void>();

  constructor(
    private readonly app: App,
    private readonly settings: () => BibleStudySettings,
  ) {}

  /** Registers a listener; the return value unregisters it again. */
  onUpdate(callback: () => void): () => void {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }

  private notifyListeners(): void {
    for (const callback of this.listeners) callback();
  }

  /**
   * Builds the index once, in full.
   *
   * Results are collected into maps of its own and only adopted at the end.
   * That makes the build abortable: if a newer run starts meanwhile, the older
   * one discards its result instead of mixing it in.
   *
   * Queued like `processQueue`, and for the same reason. Both were protected
   * against themselves and not against each other: `buildAll` collects into
   * its own maps and adopts them at the end, and everything a debounced pass
   * had written into the *live* maps in the meantime was gone afterwards. A
   * note deleted during the rebuild came back as a mention, and a changed one
   * lost its change — until the file was touched again.
   */
  async buildAll(): Promise<void> {
    this.queue = this.queue.then(() => this.buildEverything()).catch(() => undefined);
    await this.queue;
  }

  /**
   * Paths that changed while a full build was running.
   *
   * The queue alone is not enough: `delete` and `rename` reach into the live
   * maps immediately so the view does not point at a deleted file. Whatever
   * that produces the rebuild has to catch up on — its own state is older at
   * that point.
   */
  private changedDuringBuild: string[] = [];
  private buildRunning = false;

  private async buildEverything(): Promise<void> {
    if (this.disposed) return;
    const run = ++this.buildRun;
    this.buildRunning = true;
    this.changedDuringBuild = [];

    const mentions = new Map<string, MentionHit[]>();
    const notes = new Map<string, VerseNoteHit[]>();
    const fileKeys = new Map<string, string[]>();

    // The vault is processed in chunks so the interface can breathe between
    // blocks — with a few thousand notes that is noticeable.
    const files = this.app.vault.getMarkdownFiles();
    for (let i = 0; i < files.length; i++) {
      await this.indexFileInto(files[i], mentions, notes, fileKeys);
      if (i % 50 === 49) {
        await new Promise((weiter) => window.setTimeout(weiter, 0));
        if (run !== this.buildRun) return; // überholt
      }
    }
    if (run !== this.buildRun || this.disposed) return;

    this.mentions = mentions;
    this.notes = notes;
    this.fileKeys = fileKeys;
    this.buildRunning = false;

    // What arrived during the build is not yet in its result.
    for (const path of this.changedDuringBuild) {
      const file = this.app.vault.getAbstractFileByPath(path);
      this.remove(path);
      if (file instanceof TFile && file.extension === "md") await this.indexFile(file);
    }
    this.changedDuringBuild = [];
    this.notifyListeners();
  }

  /** Subscribes to the vault events. Return value is for registerEvent(). */
  events(): EventRef[] {
    return [
      this.app.vault.on("modify", (file) => {
        if (file instanceof TFile) this.enqueue(file.path);
      }),
      this.app.vault.on("create", (file) => {
        if (file instanceof TFile) this.enqueue(file.path);
      }),
      this.app.vault.on("delete", (file) => {
        if (file instanceof TFile) {
          this.remove(file.path);
          this.rememberForBuild(file.path);
          this.notifyListeners();
        }
      }),
      this.app.vault.on("rename", (file, alterPfad) => {
        this.remove(alterPfad);
        this.rememberForBuild(alterPfad);
        if (file instanceof TFile) this.enqueue(file.path);
      }),
    ];
  }

  /**
   * Disposed — running passes should throw their result away.
   *
   * `dispose()` used to clear only the timer. A `buildAll` that was in the
   * middle of several thousand files at shutdown read them to the end and then
   * still adopted its maps. On a plugin reload that pass carried on alongside
   * the fresh instance's.
   */
  private disposed = false;

  dispose(): void {
    this.disposed = true;
    // Advance both counters: running passes recognise from this that they
    // were overtaken, and abort at their next checkpoint.
    this.buildRun++;
    if (this.pendingTimer !== null) window.clearTimeout(this.pendingTimer);
    this.pendingTimer = null;
    this.batchStartedAt = null;
    this.changedPaths.clear();
    this.changedDuringBuild = [];
    this.buildRunning = false;
    this.listeners.clear();
  }

  /**
   * Collects changes and processes them in a batch.
   *
   * While typing, `modify` fires every second or so; without this delay the
   * index would run along with every keystroke.
   */
  /** Records a path so a running full build catches up on it. */
  private rememberForBuild(path: string): void {
    if (this.buildRunning) this.changedDuringBuild.push(path);
  }

  private enqueue(path: string): void {
    if (this.disposed) return;
    this.changedPaths.add(path);
    this.rememberForBuild(path);
    // Upper bound: when a sync drags in hundreds of files less than 600 ms
    // apart, the timer kept resetting and never fired until the storm was
    // over — the index would stay stale.
    if (this.batchStartedAt === null) this.batchStartedAt = Date.now();
    if (Date.now() - this.batchStartedAt >= 5000) {
      if (this.pendingTimer !== null) window.clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
      this.schedule();
      return;
    }

    if (this.pendingTimer !== null) window.clearTimeout(this.pendingTimer);
    this.pendingTimer = window.setTimeout(() => this.schedule(), 600);
  }

  /** When the current collection window began. */
  private batchStartedAt: number | null = null;

  /**
   * What is currently being processed — passes run one after another, never in
   * parallel.
   *
   * `buildAll` and `MediaIndexManager.reload` each carry a run number, because
   * two overlapping runs doubled every mention there. `processQueue` had none,
   * and it has the same problem: it removes a file from the index and enters
   * it again after an `await`. If a second pass starts in between, its
   * `remove` finds nothing left to clean up — both enter, and the badge beside
   * the verse number shows 2 instead of 1.
   *
   * A run number would only discard *one* of the two passes here and thereby
   * drop changes. Queueing them is the better answer: the second begins when
   * the first is done, and takes along whatever accumulated meanwhile.
   */
  private queue: Promise<void> = Promise.resolve();

  private schedule(): void {
    if (this.disposed) return;
    this.queue = this.queue.then(() => this.processQueue()).catch(() => undefined);
  }

  /** For tests only: waits until the queued passes are through. */
  async settled(): Promise<void> {
    await this.queue;
  }

  private async processQueue(): Promise<void> {
    if (this.disposed) return;
    this.pendingTimer = null;
    this.batchStartedAt = null;
    const pfade = [...this.changedPaths];
    this.changedPaths.clear();

    for (const path of pfade) {
      const file = this.app.vault.getAbstractFileByPath(path);
      this.remove(path);
      if (file instanceof TFile && file.extension === "md") {
        await this.indexFile(file);
      }
      if (this.disposed) return;
    }
    this.notifyListeners();
  }

  private remove(path: string): void {
    const key = this.fileKeys.get(path);
    if (!key) return;

    for (const s of key) {
      const mentions = this.mentions.get(s);
      if (mentions) {
        const remaining = mentions.filter((e) => e.sourcePath !== path);
        if (remaining.length) this.mentions.set(s, remaining);
        else this.mentions.delete(s);
      }
      const notes = this.notes.get(s);
      if (notes) {
        const remaining = notes.filter((n) => n.sourcePath !== path);
        if (remaining.length) this.notes.set(s, remaining);
        else this.notes.delete(s);
      }
    }
    this.fileKeys.delete(path);
  }

  private async indexFile(file: TFile): Promise<void> {
    await this.indexFileInto(file, this.mentions, this.notes, this.fileKeys);
  }

  /**
   * Enters a file into the given stores.
   *
   * The stores come from outside so that `buildAll` can collect into maps of
   * its own without touching the live index.
   */
  private async indexFileInto(
    file: TFile,
    mentions: Map<string, MentionHit[]>,
    notes: Map<string, VerseNoteHit[]>,
    fileKeys: Map<string, string[]>,
  ): Promise<void> {
    const settings = this.settings();
    if (isInsideBibleFolder(file.path, settings.bibleFolder)) return;
    if (isInsideExcludedFolder(file.path, settings.excludedFolders)) return;

    const key: string[] = [];

    // One of our own verse notes? Recognisable by the `verse` frontmatter field.
    const noteKey = this.verseNoteKey(file);
    if (noteKey) {
      const kopfdaten = this.app.metadataCache.getFileCache(file)?.frontmatter;
      const entry: VerseNoteHit = { file: file, sourcePath: file.path };
      const highlightText = kopfdaten?.highlight;
      if (typeof highlightText === "string" && highlightText) entry.highlight = highlightText;

      const list = notes.get(noteKey) ?? [];
      list.push(entry);
      notes.set(noteKey, list);
      key.push(noteKey);
    }

    // Mentions in running text and in wiki links.
    const content = await this.app.vault.cachedRead(file);
    // Hits in the frontmatter are skipped: the study pane shows the paragraph
    // around the reference, and it does not show the frontmatter.
    for (const mention of findMentions(content, { skipFrontmatter: true })) {
      const snippet = extractSnippet(content, mention.offset, mention.matchText.length);
      for (const s of mentionKeys(mention)) {
        // The verse note itself should not also show up as a mention.
        if (s === noteKey) continue;
        const list = mentions.get(s) ?? [];
        list.push({ file: file, sourcePath: file.path, mention: mention, snippet: snippet });
        mentions.set(s, list);
        key.push(s);
      }
    }

    if (key.length) fileKeys.set(file.path, key);
  }

  /** Reads from the frontmatter which verse a note refers to. */
  private verseNoteKey(file: TFile): string | null {
    const folder = normalizePath(this.settings().studyNotesFolder);
    if (!normalizePath(file.path).startsWith(`${folder}/`)) return null;

    const kopfdaten = this.app.metadataCache.getFileCache(file)?.frontmatter;
    const field = kopfdaten?.verse;

    if (typeof field === "string") {
      // The field holds a wiki link: [[1. Mose 49#14|1Mo 49:14]]
      const target = /\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/.exec(field)?.[1] ?? field;
      const reference = parseReference(target);
      if (reference?.startVerse != null) {
        return verseKey(reference.book, reference.chapter, reference.startVerse);
      }
    }

    // No frontmatter, or an unusable one: the filename carries the reference
    // too. That rescues hand-made notes and ones from a predecessor plugin
    // instead of writing them off as mere mentions.
    const fromName = parseNoteFileName(file.basename);
    if (fromName?.startVerse != null) {
      return verseKey(fromName.book, fromName.chapter, fromName.startVerse);
    }

    return null;
  }

  // -------------------------------------------------------------- Queries

  mentionsFor(book: BibleBook, chapter: number, verse: number): MentionHit[] {
    return this.mentions.get(verseKey(book, chapter, verse)) ?? [];
  }

  notesFor(book: BibleBook, chapter: number, verse: number): VerseNoteHit[] {
    return this.notes.get(verseKey(book, chapter, verse)) ?? [];
  }

  /** Total for the badge beside the verse number. */
  countFor(book: BibleBook, chapter: number, verse: number): number {
    const s = verseKey(book, chapter, verse);
    return (this.mentions.get(s)?.length ?? 0) + (this.notes.get(s)?.length ?? 0);
  }
}
