import { App, Notice, TFile, type EventRef } from "obsidian";
import type { BibleBook } from "../core/types";
import type { BibleStudySettings } from "../core/settings";
import { findMentions, mentionKeys, verseKey, type Mention } from "../core/mentionScanner";
import { extractSnippet, propertySnippet, type Snippet } from "../core/snippetExtractor";
import { isInsideBibleFolder, isInsideExcludedFolder } from "../core/pathResolver";
import { chapterLastVerse } from "../obsidian/vaultAccess";

/**
 * Records which note mentions which verse.
 *
 * The build runs once at startup and after that only for the file that
 * changed. Bible files stay out of it — otherwise every verse would quote
 * itself through its chapter's navigation line.
 */

export interface MentionHit {
  /** Path the entry came into the index under; used for cleanup across renames. */
  sourcePath: string;
  file: TFile;
  mention: Mention;
  snippet: Snippet;
}

/** The maps one pass enters files into: the live index, or a full build's own. */
interface Stores {
  mentions: Map<string, MentionHit[]>;
  fileKeys: Map<string, string[]>;
}

/** How long a full build may work before it hands the thread back. */
export const BUILD_SLICE_MS = 12;

interface VaultVerseIndexerOptions {
  disabled?: boolean;
}

export class VaultVerseIndexer {
  /** When disabled (e.g. in Lite Mode), background vault scans and indexing are skipped. */
  private disabled: boolean;

  get isDisabled(): boolean {
    return this.disabled;
  }

  setDisabled(disabled: boolean): void {
    this.disabled = disabled;
    if (disabled) {
      this.buildRun++;
      if (this.pendingTimer !== null) window.clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
      this.batchStartedAt = null;
      this.changedPaths.clear();
      this.changedDuringBuild.clear();
      this.buildRunning = false;
      this.mentions.clear();
      this.fileKeys.clear();
      this.initialBuildCompleted = false;
      this.notifyListeners();
    }
  }

  /** Verse key → mentions in vault notes. */
  private mentions = new Map<string, MentionHit[]>();
  /** File → verse keys, so a change can clean up precisely. */
  private fileKeys = new Map<string, string[]>();

  private pendingTimer: number | null = null;
  private buildRun = 0;
  private changedPaths = new Set<string>();
  private listeners = new Set<() => void>();
  private initialBuildCompleted = false;

  get hasCompletedInitialBuild(): boolean {
    return this.disabled || this.initialBuildCompleted;
  }

  constructor(
    private readonly app: App,
    private readonly settings: () => BibleStudySettings,
    options?: VaultVerseIndexerOptions,
  ) {
    this.disabled = options?.disabled ?? false;
  }

  /** Registers a listener; the return value unregisters it again. */
  onUpdate(callback: () => void): () => void {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }

  private notifyListeners(): void {
    for (const callback of this.listeners) {
      try {
        callback();
      } catch (error) {
        console.error("[Bible Study Companion] A view failed to update from the index:", error);
      }
    }
  }

  /** Builds the index once, in full. */
  async buildAll(): Promise<void> {
    if (this.disabled || this.disposed) return;
    const run = ++this.buildRun;
    this.queue = this.queue.then(() => this.buildEverything(run)).catch(logQueueError);
    await this.queue;
  }

  private changedDuringBuild = new Set<string>();
  private buildRunning = false;
  private lastFailureNotice = 0;

  private async buildEverything(run: number): Promise<void> {
    if (this.disposed || this.disabled || run !== this.buildRun) return;
    this.buildRunning = true;
    this.changedDuringBuild.clear();
    this.failedPaths = [];

    try {
      const mentions = new Map<string, MentionHit[]>();
      const fileKeys = new Map<string, string[]>();

      const files = this.app.vault.getMarkdownFiles();
      let sliceStart = performance.now();
      for (let i = 0; i < files.length; i++) {
        await this.indexFileSafely(files[i], { mentions, fileKeys });
        if (performance.now() - sliceStart >= BUILD_SLICE_MS) {
          await new Promise((resolve) => window.setTimeout(resolve, 0));
          if (run !== this.buildRun || this.disabled || this.disposed) return;
          sliceStart = performance.now();
        }
      }
      if (run !== this.buildRun || this.disabled || this.disposed) return;

      this.mentions = mentions;
      this.fileKeys = fileKeys;
      this.buildRunning = false;

      const changed = [...this.changedDuringBuild];
      this.changedDuringBuild.clear();
      for (const path of changed) {
        if (run !== this.buildRun || this.disabled || this.disposed) return;
        const file = this.app.vault.getAbstractFileByPath(path);
        this.remove(path);
        if (file instanceof TFile && file.extension === "md") await this.indexFile(file);
        if (run !== this.buildRun || this.disabled || this.disposed) return;
      }
      this.initialBuildCompleted = true;
      this.reportFailures();
      this.notifyListeners();
    } finally {
      if (run === this.buildRun) this.buildRunning = false;
    }
  }

  /** Subscribes to the vault events. Return value is for registerEvent(). */
  events(): EventRef[] {
    if (this.disabled) return [];
    return [
      this.app.vault.on("modify", (file) => {
        if (file instanceof TFile) this.enqueue(file.path);
      }),
      this.app.vault.on("create", (file) => {
        if (file instanceof TFile) this.enqueue(file.path);
      }),
      this.app.vault.on("delete", (file) => {
        if (this.disabled || this.disposed) return;
        if (file instanceof TFile) {
          this.remove(file.path);
          this.rememberForBuild(file.path);
          this.notifyListeners();
        }
      }),
      this.app.vault.on("rename", (file, oldPath) => {
        if (this.disabled || this.disposed) return;
        this.remove(oldPath);
        this.rememberForBuild(oldPath);
        if (file instanceof TFile) this.enqueue(file.path);
      }),
    ];
  }

  private disposed = false;

  dispose(): void {
    this.disposed = true;
    this.buildRun++;
    if (this.pendingTimer !== null) window.clearTimeout(this.pendingTimer);
    this.pendingTimer = null;
    this.batchStartedAt = null;
    this.changedPaths.clear();
    this.changedDuringBuild.clear();
    this.buildRunning = false;
    this.listeners.clear();
  }

  private rememberForBuild(path: string): void {
    if (this.buildRunning) this.changedDuringBuild.add(path);
  }

  private enqueue(path: string): void {
    if (this.disabled || this.disposed) return;
    this.changedPaths.add(path);
    this.rememberForBuild(path);
    if (this.batchStartedAt === null) this.batchStartedAt = Date.now();
    if (Date.now() - this.batchStartedAt >= 5000) {
      if (this.pendingTimer !== null) window.clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
      this.batchStartedAt = null;
      this.schedule();
      return;
    }

    if (this.pendingTimer !== null) window.clearTimeout(this.pendingTimer);
    this.pendingTimer = window.setTimeout(() => this.schedule(), 600);
  }

  private batchStartedAt: number | null = null;
  private queue: Promise<void> = Promise.resolve();

  private schedule(): void {
    if (this.disabled || this.disposed) return;
    this.queue = this.queue.then(() => this.processQueue()).catch(logQueueError);
  }

  /** For tests only: waits until the queued passes are through. */
  async settled(): Promise<void> {
    await this.queue;
  }

  private async processQueue(): Promise<void> {
    if (this.disabled || this.disposed) return;
    this.pendingTimer = null;
    this.batchStartedAt = null;
    this.failedPaths = [];
    const paths = [...this.changedPaths];
    this.changedPaths.clear();

    for (const path of paths) {
      const file = this.app.vault.getAbstractFileByPath(path);
      this.remove(path);
      if (file instanceof TFile && file.extension === "md") {
        await this.indexFile(file);
      }
      if (this.disabled || this.disposed) return;
    }
    this.reportFailures();
    this.notifyListeners();
  }

  private remove(path: string): void {
    const keys = this.fileKeys.get(path);
    if (!keys) return;

    for (const s of keys) {
      const mentions = this.mentions.get(s);
      if (mentions) {
        const remaining = mentions.filter((e) => e.sourcePath !== path);
        if (remaining.length) this.mentions.set(s, remaining);
        else this.mentions.delete(s);
      }
    }
    this.fileKeys.delete(path);
  }

  private async indexFile(file: TFile): Promise<void> {
    await this.indexFileSafely(file, { mentions: this.mentions, fileKeys: this.fileKeys });
  }

  private failedPaths: string[] = [];

  private async indexFileSafely(file: TFile, stores: Stores): Promise<void> {
    try {
      await this.indexFileInto(file, stores);
    } catch {
      this.failedPaths.push(file.path);
    }
  }

  private reportFailures(): void {
    if (this.failedPaths.length === 0) return;
    const paths = this.failedPaths;
    this.failedPaths = [];
    const shown = paths.slice(0, 5).join(", ");
    console.warn(
      `[Bible Study Companion] ${paths.length} file(s) could not be read and are missing from the index: ` +
        `${shown}${paths.length > 5 ? ", …" : ""}`,
    );
    if (Date.now() - this.lastFailureNotice > 60_000) {
      this.lastFailureNotice = Date.now();
      new Notice(
        `${paths.length} Notiz${paths.length === 1 ? "" : "en"} konnte${paths.length === 1 ? "" : "n"} ` +
          `nicht gelesen werden und fehl${paths.length === 1 ? "t" : "en"} im Index: ${shown}${paths.length > 5 ? ", …" : ""}`,
        0,
      );
    }
  }

  private async indexFileInto(file: TFile, { mentions, fileKeys }: Stores): Promise<void> {
    const settings = this.settings();
    if (isInsideBibleFolder(file.path, settings.bibleFolder)) return;
    if (isInsideExcludedFolder(file.path, settings.excludedFolders)) return;

    const content = await this.app.vault.cachedRead(file);
    if (this.disabled || this.disposed) return;

    const keys: string[] = [];
    const lastVerseOf = (book: BibleBook, chapter: number) =>
      chapterLastVerse(this.app, book, chapter, settings.bibleFolder);

    for (const mention of findMentions(content, { skipFrontmatter: true, properties: settings.referenceProperties })) {
      const snippet = mention.property
        ? propertySnippet(content, mention.offset, mention.matchText.length, mention.property)
        : extractSnippet(content, mention.offset, mention.matchText.length);
      for (const s of mentionKeys(mention, lastVerseOf)) {
        const list = mentions.get(s) ?? [];
        list.push({ file, sourcePath: file.path, mention, snippet });
        mentions.set(s, list);
        keys.push(s);
      }
    }

    if (keys.length) fileKeys.set(file.path, keys);
  }

  // -------------------------------------------------------------- Queries

  mentionsFor(book: BibleBook, chapter: number, verse: number): MentionHit[] {
    if (this.disabled) return [];
    return this.mentions.get(verseKey(book, chapter, verse)) ?? [];
  }

  /** Total for the badge beside the verse number. */
  countFor(book: BibleBook, chapter: number, verse: number): number {
    if (this.disabled) return 0;
    return this.mentions.get(verseKey(book, chapter, verse))?.length ?? 0;
  }
}

/** The queue goes on after a failed pass; the failure itself must not go unseen. */
function logQueueError(error: unknown): void {
  console.error("[Bible Study Companion] An index pass failed:", error);
}
