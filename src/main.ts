import { withProgressNotice } from "./ui/progressNotice";
import { failureNotice } from "./ui/failureNotice";
import { removeAnnouncers } from "./ui/announce";
import { registerCommands } from "./commands";
import {
  MarkdownView,
  Menu,
  Notice,
  Platform,
  Plugin,
  TFile,
  type EventRef,
  type TAbstractFile,
  type WorkspaceLeaf,
} from "obsidian";
import type { BibleBook, ScriptureRef } from "./core/types";
import {
  cleanFolderList,
  followRename,
  isLiteMode,
  mergeSettings,
  PATH_SETTINGS,
  resolveOpenLocation,
  type BibleStudySettings,
  type OpenLocation,
} from "./core/settings";
import { chapterOfPath, isInsideBibleFolder } from "./core/pathResolver";
import { selectedReference } from "./core/referenceParser";
import { BibleReaderView, BIBLE_VIEW_TYPE } from "./views/BibleReaderView";
import { BibleRefsSidebarView, BIBLE_REFS_SIDEBAR_VIEW_TYPE } from "./views/BibleRefsSidebarView";
import { BibleStudySettingTab } from "./settings/SettingsTab";
import { VaultVerseIndexer } from "./indexers/VaultVerseIndexer";
import { MediaIndexManager } from "./indexers/MediaIndexManager";
import { createTransclusionProcessor } from "./render/TransclusionProcessor";
import { createLivePreviewEmbeds, embedsStale, nextEmbedGeneration } from "./editor/livePreviewEmbeds";
import { QuickInsertModal } from "./modals/QuickInsertModal";
import { hidePopover } from "./ui/Popover";
import { groupDigits, parseBibleLink } from "./core/pipeMigration";
import { wikiLinkTargetAt } from "./core/wikiLinkAt";
import {
  shouldInterceptClick,
  findLinkElement,
  findEditorLinkElement,
  extractLinkTarget,
} from "./core/linkInterception";
import {
  scanVaultForPipes,
  applyPipeMigration,
  releaseVaultMigrationLock,
  tryAcquireVaultMigrationLock,
  type MigrationScan,
} from "./obsidian/pipeMigrationRunner";
import { ConfirmModal } from "./modals/ConfirmModal";
import { spansChapters } from "./core/refRange";
import { chapterLastVerse, findChapterFile } from "./obsidian/vaultAccess";
import { EditorView } from "@codemirror/view";
import { HOVER_SOURCE } from "./views/hoverPreview";
import { RefsViewStateCache } from "./core/refsViewStateCache";
import { COMMAND_NAMES, VIEW_NAMES } from "./core/uiNames";
import type { ViewServices } from "./views/services";

/**
 * Bible Study Companion
 *
 * The business logic lives in src/core/ and knows nothing of Obsidian. This
 * file wires it to the workspace: view, ribbon, commands, menus.
 */
export default class BibleStudyCompanionPlugin extends Plugin {
  override settings: BibleStudySettings = mergeSettings(undefined);
  private indexer!: VaultVerseIndexer;
  private media!: MediaIndexManager;
  private readonly refsStateCache = new RefsViewStateCache(50);
  private indexerEventRefs: EventRef[] = [];
  private ribbonIcon: HTMLElement | null = null;
  private services!: ViewServices;
  private viewsRegistered = false;
  private linkInterceptionRegistered = false;
  private chapterOfferRegistered = false;
  private wasLite = false;
  private unloaded = false;
  private readonly linkedDocs = new WeakSet<Document>();

  override async onload(): Promise<void> {
    this.unloaded = false;
    await this.loadSettings();
    this.lastIndexed = this.indexRelevantSettings();
    this.lastDrawn = this.viewRelevantSettings();

    const lite = isLiteMode(this.settings, Platform.isPhone);
    this.wasLite = lite;
    this.indexer = new VaultVerseIndexer(this.app, () => this.settings, { disabled: lite });
    if (!lite) {
      this.registerIndexerEvents();
    }

    this.media = new MediaIndexManager(this.app, () => this.settings);

    /*
     * The media index is a single file; re-reading it is cheap.
     *
     * All four events, not just `modify`. Anyone creating the index file by
     * hand, or installing the plugin on a second device where sync brings the
     * file in only *after* `onLayoutReady`, otherwise saw no media at all
     * until Obsidian restarted. On delete and rename the old contents stayed
     * put. It never showed up because `linkMedium` reloads by itself after
     * creating the file.
     *
     * On rename the old path counts too: if the file is now called something
     * else, the index is gone from the configured address.
     */
    const affectsIndex = (file: TAbstractFile, oldPath?: string): boolean =>
      !isLiteMode(this.settings, Platform.isPhone) &&
      (this.media.isIndexFile(file.path) ||
        (oldPath !== undefined && this.media.isIndexFile(oldPath)));

    // Registered individually rather than in a loop: `vault.on` is overloaded
    // per event name and does not accept a union type.
    this.registerEvent(
      this.app.vault.on("modify", (file) => {
        if (affectsIndex(file)) void this.refreshMedia();
      }),
    );
    this.registerEvent(
      this.app.vault.on("create", (file) => {
        if (affectsIndex(file)) void this.refreshMedia();
      }),
    );
    this.registerEvent(
      this.app.vault.on("delete", (file) => {
        if (affectsIndex(file)) void this.refreshMedia();
        this.refsStateCache.delete(file.path);
      }),
    );
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        if (oldPath) void this.followRenamedPath(oldPath, file.path);
        if (affectsIndex(file, oldPath)) void this.refreshMedia();
        if (oldPath) this.refsStateCache.rename(oldPath, file.path);
        if (oldPath && file instanceof TFile && !isLiteMode(this.settings, Platform.isPhone)) {
          void this.media.followRename(oldPath, file.path);
        }
      }),
    );

    // What the views are handed; one object, built once, shared by the views.
    this.services = {
      settings: () => this.settings,
      indexer: this.indexer,
      media: this.media,
      excludeFolder: (folder) => this.excludeFolderFromMentions(folder),
      ignoreArchiveFolder: (folder) => this.ignoreFolderFromArchiveHint(folder),
      persistSettings: () => this.saveSettings(),
      showRef: (ref) => void this.showPassage(ref),
      refsStateCache: this.refsStateCache,
    };

    if (!lite) {
      this.ensureCustomViews();
    } else {
      this.detachCustomLeaves();
    }

    this.app.workspace.onLayoutReady(() => {
      if (this.unloaded) return;
      if (!isLiteMode(this.settings, Platform.isPhone)) {
        void this.indexer.buildAll();
        void this.media.reload();
      } else {
        this.detachCustomLeaves();
      }
    });

    if (!lite) {
      this.ensureRibbonIcon();
    }

    registerCommands({
      app: this.app,
      addCommand: (command) => this.addCommand(command),
      settings: () => this.settings,
      openBible: () => this.openBible(undefined, { focus: true }),
      openStudy: () => this.openStudy(),
      openBibleRefsSidebar: () => this.openBibleRefsSidebar(),
      showPassage: (ref) => this.showPassage(ref),
      openQuickInsert: () => this.openQuickInsert(),
      formatBibleLinksInVault: () => this.formatBibleLinksInVault(),
    });

    if (!lite) {
      this.ensureLinkInterception();
    }

    // Right-click on a Bible file in the file tree.
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (isLiteMode(this.settings, Platform.isPhone)) return;
        if (!(file instanceof TFile)) return;
        if (!isInsideBibleFolder(file.path, this.settings.bibleFolder)) return;
        const position = chapterOfPath(file.path, this.settings.bibleFolder);
        if (!position) return;

        menu.addItem((entry) =>
          entry
            .setTitle("In der Bibel öffnen")
            .setIcon("book-open")
            .onClick(() => void this.showRef(position.book, position.chapter, null)),
        );
      }),
    );

    // Right-click on a selected reference in a note.
    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu, editor) => {
        const reference = selectedReference(editor.getSelection());
        if (!reference) return;
        menu.addItem((entry) =>
          entry
            .setTitle("In der Bibel öffnen")
            .setIcon("book-open")
            .onClick(() => void this.showPassage(reference)),
        );
      }),
    );

    // Obsidian does not render verse ranges in embeds itself. Both routes are
    // needed: the post-processor applies in reading view, the CodeMirror
    // plugin in live preview. Obsidian's embed widget in the editor does not
    // run through the post-processors.
    const openInReader = (ref: ScriptureRef) =>
      void this.showPassage(ref);
    this.registerMarkdownPostProcessor(createTransclusionProcessor(this.app, () => this.settings, openInReader));
    this.registerEditorExtension(createLivePreviewEmbeds(this.app, () => this.settings, openInReader));

    /*
     * Register the page preview.
     *
     * This makes „Bible Study Companion" appear under Settings → Page preview
     * as its own source, where it can be switched on and off separately.
     * `defaultMod: true` means: preview on hover with Ctrl/Cmd held — the same
     * default as in the editor.
     */
    if (typeof this.registerHoverLinkSource === "function") {
      this.registerHoverLinkSource(HOVER_SOURCE, {
        display: "Bible Study Companion",
        defaultMod: true,
      });
    }

    if (typeof this.registerObsidianProtocolHandler === "function") {
      this.registerObsidianProtocolHandler("bible-study-companion-reload", () => {
        const id = this.manifest.id;
        const plugins = (this.app as unknown as {
          plugins?: {
            disablePlugin: (id: string) => Promise<void>;
            enablePlugin: (id: string) => Promise<void>;
          };
        }).plugins;
        if (!plugins) return;
        void (async () => {
          try {
            await plugins.disablePlugin(id);
            await plugins.enablePlugin(id);
            new Notice("Bible Study Companion neu geladen.");
          } catch (error) {
            failureNotice("Bible Study Companion konnte nicht neu geladen werden.", error, "Bitte starte Obsidian neu.");
          }
        })();
      });
    }

    // Rewrites multi-verse link anchors (e.g. "Matthäus 5#1-3" -> "Matthäus 5#1")
    // for Obsidian's native page-preview plugin, so hovering verse ranges finds the
    // existing first-verse heading instead of failing with "Heading not found".
    type HoverLinkWorkspace = {
      on(name: "hover-link", callback: (event: { linktext?: string }) => void): EventRef;
    };
    this.registerEvent(
      (this.app.workspace as unknown as HoverLinkWorkspace).on("hover-link", (event) => {
        if (!event || !event.linktext) return;
        const ref = this.resolveBibleLink(event.linktext);
        if (!ref || ref.startVerse === null) return;
        const isRange =
          spansChapters(ref) ||
          (ref.ranges?.length ?? 0) > 1 ||
          (ref.endVerse !== null && ref.endVerse > ref.startVerse);
        if (isRange && event.linktext.includes("#")) {
          const [path] = event.linktext.split("#");
          event.linktext = `${path}#${ref.startVerse}`;
        }
      }),
    );

    this.addSettingTab(this.settingTab);

    // A chapter file opened as text — from the search, the file list or a
    // bookmark — gets a button in its header that shows it in the reader.
    if (!lite) {
      this.ensureChapterOfferEvents();
      this.app.workspace.onLayoutReady(() => {
        if (!this.unloaded) this.offerReaderForChapterFiles();
      });
    }
  }

  /** The „In der Bibel öffnen“ buttons, per Markdown view that shows a chapter file. */
  private readonly readerActions = new Map<MarkdownView, HTMLElement>();

  /** Kept, so a command can have the open settings draw themselves anew. */
  private readonly settingTab = new BibleStudySettingTab(this.app, this);

  /**
   * Reloads `data.json` when another device or external tool changed it (e.g.
   * Obsidian Sync across Mac, iPad, and iPhone), and refreshes only what
   * actually differs from the previous state.
   */
  override async onExternalSettingsChange(): Promise<void> {
    if (this.rebuildTimer !== null) {
      window.clearTimeout(this.rebuildTimer);
      this.rebuildTimer = null;
    }
    await this.loadSettings();
    this.applyChangedSettings();
    if (this.settingTab.containerEl?.isConnected) {
      this.settingTab.display();
    }
  }

  private ensureCustomViews(): void {
    if (this.viewsRegistered || !this.services) return;
    this.viewsRegistered = true;
    this.registerView(BIBLE_VIEW_TYPE, (leaf: WorkspaceLeaf) => new BibleReaderView(leaf, this.services));
    this.registerView(
      BIBLE_REFS_SIDEBAR_VIEW_TYPE,
      (leaf: WorkspaceLeaf) => new BibleRefsSidebarView(leaf, this.services),
    );
  }

  private ensureRibbonIcon(): void {
    if (this.ribbonIcon) return;
    this.ribbonIcon = this.addRibbonIcon("book-open", COMMAND_NAMES["open-bible"], () => {
      void this.openBible(undefined, { focus: true });
    });
    /*
     * Right-click offers the opening locations without the detour through the
     * settings — and the reference search.
     *
     * Deliberately a single ribbon icon: the community store guidelines ask
     * for it, and a second button for something already reachable as a command
     * and through a self-assigned shortcut costs more room in the bar than it
     * returns.
     */
    this.ribbonIcon.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      const menu = new Menu();
      const entries: [OpenLocation, string, string][] = [
        ["right", "Rechte Seitenleiste", "panel-right"],
        ["tab", "Hauptfenster / Tab", "layout"],
        ["left", "Linke Seitenleiste", "panel-left"],
      ];
      for (const [location, caption, symbol] of entries) {
        menu.addItem((entry) =>
          entry
            .setTitle(`Bibel öffnen: ${caption}`)
            .setIcon(symbol)
            .onClick(() => void this.openBible(location, { focus: true })),
        );
      }
      menu.addSeparator();
      menu.addItem((entry) =>
        entry
          .setTitle(COMMAND_NAMES["quick-insert"])
          .setIcon("search")
          .onClick(() => this.openQuickInsert()),
      );
      menu.addItem((entry) =>
        entry
          .setTitle(VIEW_NAMES.refs)
          .setIcon("book-marked")
          .onClick(() => void this.openBibleRefsSidebar()),
      );
      menu.showAtMouseEvent(event);
    });
  }

  private removeRibbonIcon(): void {
    if (this.ribbonIcon) {
      if (typeof this.ribbonIcon.remove === "function") this.ribbonIcon.remove();
      this.ribbonIcon = null;
    }
  }

  private ensureLinkInterception(): void {
    if (this.linkInterceptionRegistered) return;
    this.linkInterceptionRegistered = true;
    this.registerLinkClickInterception();
  }

  private ensureChapterOfferEvents(): void {
    if (this.chapterOfferRegistered) return;
    this.chapterOfferRegistered = true;
    const offer = () => this.offerReaderForChapterFiles();
    this.registerEvent(this.app.workspace.on("file-open", offer));
    this.registerEvent(this.app.workspace.on("layout-change", offer));
  }

  private detachCustomLeaves(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(BIBLE_VIEW_TYPE)) leaf.detach();
    for (const leaf of this.app.workspace.getLeavesOfType(BIBLE_REFS_SIDEBAR_VIEW_TYPE)) leaf.detach();
  }

  private offerReaderForChapterFiles(): void {
    if (isLiteMode(this.settings, Platform.isPhone)) {
      for (const button of this.readerActions.values()) button.remove();
      this.readerActions.clear();
      return;
    }
    const seen = new Set<MarkdownView>();
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      if (!(leaf.view instanceof MarkdownView)) continue;
      const view = leaf.view;
      seen.add(view);
      const chapter = view.file ? chapterOfPath(view.file.path, this.settings.bibleFolder) : null;
      const button = this.readerActions.get(view);
      if (!chapter) {
        button?.remove();
        this.readerActions.delete(view);
      } else if (!button) {
        const action = view.addAction("book-open", "In der Bibel öffnen", () => {
          // Read at the click: the view may show another chapter by now.
          const now = view.file ? chapterOfPath(view.file.path, this.settings.bibleFolder) : null;
          if (now) void this.showRef(now.book, now.chapter, null);
        });
        this.readerActions.set(view, action);
      }
    }
    for (const [view, button] of this.readerActions) {
      if (seen.has(view)) continue;
      button.remove();
      this.readerActions.delete(view);
    }
  }

  override onunload(): void {
    this.unloaded = true;
    releaseVaultMigrationLock();
    this.settingTab.hide();
    removeAnnouncers();
    this.removeRibbonIcon();
    for (const button of this.readerActions.values()) button.remove();
    this.readerActions.clear();
    if (this.rebuildTimer !== null) {
      window.clearTimeout(this.rebuildTimer);
      this.rebuildTimer = null;
    }
    this.unregisterIndexerEvents();
    this.indexer?.dispose();
    this.media?.dispose();
    // The menu hangs off document.body, not off the view. If the plugin is
    // disabled while a menu is open, it would stay behind along with its
    // global listeners.
    hidePopover();
    this.refsStateCache.clear();
  }

  async loadSettings(): Promise<void> {
    const data: unknown = await this.loadData();
    const isPlainObject = data !== null && typeof data === "object" && !Array.isArray(data);
    if (!isPlainObject) await this.keepUnreadableSettings();
    this.settings = mergeSettings(data);
  }

  /**
   * A `data.json` that is there but cannot be read (cut off by a sync, edited by
   * hand) arrives as nothing, and the defaults would quietly replace it on the
   * next save. It is kept beside it under a name of its own, and said once.
   */
  private async keepUnreadableSettings(): Promise<void> {
    const adapter = this.app.vault?.adapter;
    const dir = this.manifest?.dir;
    if (!adapter || !dir) return;
    const path = `${dir}/data.json`;
    try {
      if (!(await adapter.exists(path))) return;
      const raw = await adapter.read(path);
      if (!raw.trim()) return;
      try {
        const parsed: unknown = JSON.parse(raw);
        if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) return;
      } catch {
        // unreadable: keep it below
      }
      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, "0");
      const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
      const copy = `${dir}/data.beschaedigt-${stamp}.json`;
      await adapter.write(copy, raw);
      new Notice(
        "Die Einstellungen von Bible Study Companion ließen sich nicht lesen; es gelten die Standardwerte. " +
          `Die alte Datei liegt als ${copy.split("/").pop()} im Plugin-Ordner.`,
        0,
      );
    } catch {
      // Nothing to keep or no way to keep it: the defaults stand.
    }
  }

  /**
   * Remembers what the index and the views were last set to.
   *
   * The settings field saves on every keystroke. Without this comparison,
   * typing a folder path would run a full pass over the vault for every single
   * character — and, long overlooked, a full redraw of every open Bible view
   * for every character too: read the file, build the chapter, against a path
   * that does not yet exist after three letters.
   */
  private lastIndexed = "";
  private lastDrawn = "";

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
    if (this.unloaded) return;

    // Wait a moment first: while typing the next keystroke follows at once.
    if (this.rebuildTimer !== null) window.clearTimeout(this.rebuildTimer);
    this.rebuildTimer = window.setTimeout(() => {
      this.rebuildTimer = null;
      if (this.unloaded) return;
      this.applyChangedSettings();
    }, 400);
  }

  /**
   * Catches up on whatever really changed since last time.
   *
   * Two separate comparisons: the view depends on different fields than the
   * index, and a pass over the whole vault is orders of magnitude more
   * expensive than a redraw.
   */
  private applyChangedSettings(): void {
    const forView = this.viewRelevantSettings();
    if (forView !== this.lastDrawn) {
      this.lastDrawn = forView;
      // The reading position must not be lost in the process — the view takes
      // care of that itself.
      for (const leaf of this.app.workspace.getLeavesOfType(BIBLE_VIEW_TYPE)) {
        if (leaf.view instanceof BibleReaderView) void leaf.view.refresh();
      }
      for (const leaf of this.app.workspace.getLeavesOfType(BIBLE_REFS_SIDEBAR_VIEW_TYPE)) {
        if (leaf.view instanceof BibleRefsSidebarView) void leaf.view.rescan(true, undefined, true);
      }
      this.redrawEmbeds();
      this.offerReaderForChapterFiles();
    }

    const forIndex = this.indexRelevantSettings();
    if (forIndex !== this.lastIndexed) {
      this.lastIndexed = forIndex;
      const lite = isLiteMode(this.settings, Platform.isPhone);
      if (lite) {
        this.detachCustomLeaves();
        this.unregisterIndexerEvents();
        this.indexer.setDisabled(true);
        this.media.dispose();
        this.wasLite = true;
        this.offerReaderForChapterFiles();
        this.removeRibbonIcon();
      } else {
        if (this.wasLite) {
          this.media = new MediaIndexManager(this.app, () => this.settings);
          this.services.media = this.media;
          this.wasLite = false;
        }
        this.indexer.setDisabled(false);
        this.ensureCustomViews();
        this.ensureRibbonIcon();
        this.ensureLinkInterception();
        this.ensureChapterOfferEvents();
        this.offerReaderForChapterFiles();
        this.registerIndexerEvents();
        void this.indexer.buildAll();
        void this.media.reload();
      }
    }
  }

  private rebuildTimer: number | null = null;

  /** Redraws every embedded study pane and leaves the text alone. */
  private refreshStudyPanes(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(BIBLE_VIEW_TYPE)) {
      if (leaf.view instanceof BibleReaderView) void leaf.view.refreshStudy();
    }
    for (const leaf of this.app.workspace.getLeavesOfType(BIBLE_REFS_SIDEBAR_VIEW_TYPE)) {
      if (leaf.view instanceof BibleRefsSidebarView) void leaf.view.refreshExpanded();
    }
  }

  /**
   * A renamed folder (or one above it) that a setting names: the setting
   * follows, and says so once. Without this the plugin went on looking under
   * the old name.
   */
  private async followRenamedPath(oldPath: string, newPath: string): Promise<void> {
    const changed = followRename(this.settings, oldPath, newPath);
    const keys = (Object.keys(PATH_SETTINGS) as (keyof typeof PATH_SETTINGS)[]).filter(
      (key) => changed[key] !== undefined,
    );
    const listChanged =
      changed.excludedFolders !== undefined || changed.ignoredArchiveHintFolders !== undefined;
    if (keys.length === 0 && !listChanged) return;
    const snapshot = {
      bibleFolder: this.settings.bibleFolder,
      mediaIndexPath: this.settings.mediaIndexPath,
      excludedFolders: [...this.settings.excludedFolders],
      ignoredArchiveHintFolders: [...this.settings.ignoredArchiveHintFolders],
    };
    for (const key of keys) this.settings[key] = changed[key]!;
    if (changed.excludedFolders !== undefined) this.settings.excludedFolders = changed.excludedFolders;
    if (changed.ignoredArchiveHintFolders !== undefined) {
      this.settings.ignoredArchiveHintFolders = changed.ignoredArchiveHintFolders;
    }
    try {
      await this.saveSettings();
    } catch (error) {
      this.settings.bibleFolder = snapshot.bibleFolder;
      this.settings.mediaIndexPath = snapshot.mediaIndexPath;
      this.settings.excludedFolders = snapshot.excludedFolders;
      this.settings.ignoredArchiveHintFolders = snapshot.ignoredArchiveHintFolders;
      console.warn("[Bible Study Companion] Could not persist renamed settings path:", error);
      failureNotice("Die geänderten Ordnerpfade konnten nicht gespeichert werden.", error, "Prüfe die Einstellungen von Hand.");
      return;
    }
    const lines = keys.map((key) => `${PATH_SETTINGS[key]}: ${changed[key]}`);
    if (changed.excludedFolders !== undefined) {
      lines.push(`Ausgenommene Ordner: ${changed.excludedFolders.join(", ")}`);
    }
    if (lines.length > 0) {
      new Notice(`Umbenannt — die Einstellungen folgen:\n${lines.join("\n")}`, 8000);
    }
  }

  /** Builds the scripture cards in open notes anew, in the editor and in reading view. */
  private redrawEmbeds(): void {
    nextEmbedGeneration();
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const view = leaf.view as unknown as {
        editor?: { cm?: EditorView };
        previewMode?: { rerender(full?: boolean): void };
      };
      view.editor?.cm?.dispatch({ effects: embedsStale.of(null) });
      view.previewMode?.rerender(true);
    }
  }

  /** Everything whose change requires the index to be rebuilt. */
  private indexRelevantSettings(): string {
    return [
      this.settings.bibleFolder,
      this.settings.mediaIndexPath,
      this.settings.excludedFolders.join("\u0001"),
      this.settings.referenceProperties.join("\u0001"),
      this.settings.liteMode,
    ].join("\u0000");
  }

  private registerIndexerEvents(): void {
    if (this.indexerEventRefs.length > 0) return;
    for (const event of this.indexer.events()) {
      this.indexerEventRefs.push(event);
      this.registerEvent(event);
    }
  }

  private unregisterIndexerEvents(): void {
    for (const ref of this.indexerEventRefs) {
      if (typeof this.app.vault?.offref === "function") {
        this.app.vault.offref(ref);
      }
    }
    this.indexerEventRefs = [];
  }

  /** Everything whose change requires the Bible view to redraw. */
  private viewRelevantSettings(): string {
    return [this.settings.bibleFolder, this.settings.language].join("\u0000");
  }

  /**
   * Opens the Bible view and brings it to the front.
   *
   * `focus`: the ribbon and the command also hand the keyboard to the Bible —
   * revealed alone, a Bible already open in the sidebar came to the front while
   * the keys still went to the note. A scripture link keeps the focus where it is.
   */
  async openBible(location?: OpenLocation, options: { focus?: boolean } = {}): Promise<BibleReaderView | null> {
    if (isLiteMode(this.settings, Platform.isPhone)) {
      new Notice("Im Schlanken Modus nicht verfügbar.");
      return null;
    }
    const open = this.app.workspace.getLeavesOfType(BIBLE_VIEW_TYPE);

    /*
     * Whether a place was named decides what „already open“ means.
     *
     * Without a place — the ribbon, the command, a scripture link — whatever is
     * open is what was meant; bringing it to the front is the whole job.
     *
     * With a place, the right-click menu asked for exactly that one. It used to
     * be ignored: the first open view won regardless, so „Hauptfenster / Tab“
     * did nothing but flash the sidebar the Bible already sat in. Now a view
     * already in that place is revealed, and otherwise one is opened there.
     */
    const existing =
      location === undefined ? open[0] : open.find((leaf) => this.locationOf(leaf) === location);

    if (existing) {
      await this.app.workspace.revealLeaf(existing);
      const view = existing.view instanceof BibleReaderView ? existing.view : null;
      if (options.focus && view) {
        this.app.workspace.setActiveLeaf(existing, { focus: true });
        view.focusText();
      }
      return view;
    }

    const leaf = this.leafAt(location ?? resolveOpenLocation(this.settings.defaultOpenLocation, Platform.isMobile));
    if (!leaf) {
      new Notice("Die Bibel-Ansicht konnte nicht geöffnet werden.\nÖffne sie erneut über die Befehlspalette.", 0);
      return null;
    }

    await leaf.setViewState({ type: BIBLE_VIEW_TYPE, active: true });
    await this.app.workspace.revealLeaf(leaf);
    const view = leaf.view instanceof BibleReaderView ? leaf.view : null;
    if (options.focus && view) view.focusText();
    return view;
  }

  /**
   * Opens the Bible references sidebar in the right leaf.
   */
  async openBibleRefsSidebar(): Promise<BibleRefsSidebarView | null> {
    if (isLiteMode(this.settings, Platform.isPhone)) {
      new Notice("Im Schlanken Modus nicht verfügbar.");
      return null;
    }
    const existing = this.app.workspace.getLeavesOfType(BIBLE_REFS_SIDEBAR_VIEW_TYPE);
    if (existing.length > 0) {
      await this.app.workspace.revealLeaf(existing[0]);
      return existing[0].view instanceof BibleRefsSidebarView ? existing[0].view : null;
    }

    const leaf = this.app.workspace.getRightLeaf(false);
    if (!leaf) {
      new Notice(`${VIEW_NAMES.refs} konnte nicht geöffnet werden.\nÖffne sie erneut über die Befehlspalette.`, 0);
      return null;
    }

    await leaf.setViewState({ type: BIBLE_REFS_SIDEBAR_VIEW_TYPE, active: true });
    await this.app.workspace.revealLeaf(leaf);
    return leaf.view instanceof BibleRefsSidebarView ? leaf.view : null;
  }

  /**
   * Opens the quick-insert modal.
   *
   * A selection in the editor is taken as the prefill: select „1Mo 49:14“ in
   * the text, press Alt+B, and there is nothing to retype.
   */
  private openQuickInsert(): void {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    const selection = view?.editor.getSelection().trim() ?? "";
    const prefill = selectedReference(selection) ? selection : "";

    new QuickInsertModal(
      this.app,
      () => this.settings,
      (reference) => void this.showPassage(reference),
      prefill,
    ).open();
  }

  /**
   * Opens the Bible view at a passage.
   *
   * The reader shows one chapter. A passage across chapters („1Mo 49:33-50:2“)
   * opens at its first verse, marked to the end of that chapter.
   */
  showPassage(ref: ScriptureRef): Promise<void> {
    if (ref.startVerse === null || !spansChapters(ref) || isLiteMode(this.settings, Platform.isPhone)) {
      return this.showRef(ref.book, ref.chapter, ref.startVerse, ref.endVerse);
    }
    const last = chapterLastVerse(this.app, ref.book, ref.chapter, this.settings.bibleFolder);
    return this.showRef(ref.book, ref.chapter, ref.startVerse, last);
  }

  /** Opens the Bible view and jumps to a particular reference. */
  async showRef(
    book: BibleBook,
    chapter: number,
    verse: number | null,
    endVerse: number | null = null,
  ): Promise<void> {
    if (isLiteMode(this.settings, Platform.isPhone)) {
      const file = findChapterFile(this.app, book, chapter, this.settings.bibleFolder);
      if (file) {
        const leaf = this.app.workspace.getLeaf(false);
        if (leaf && typeof leaf.openFile === "function") {
          await leaf.openFile(file, verse !== null ? { eState: { subpath: `#${verse}` } } : undefined);
        }
      } else {
        new Notice(`${book.name} ${chapter} wurde im Bibelordner nicht gefunden.`);
      }
      return;
    }
    const view = await this.openBible();
    await view?.gotoPosition(book, chapter, verse, endVerse);
  }

  /**
   * Excludes a folder from the mention search.
   *
   * The setting has existed for a long time; it just ships empty, and nothing
   * in the program said it was there. An imported archive can bring thousands
   * of references (see the README). The study pane now offers the exclusion where that becomes apparent — here it is
   * only recorded.
   */
  private async excludeFolderFromMentions(folder: string): Promise<void> {
    const [clean] = cleanFolderList([folder]);
    if (!clean || this.settings.excludedFolders.includes(clean)) return;
    const previous = this.settings.excludedFolders;
    this.settings.excludedFolders = [...previous, clean];
    try {
      await this.saveSettings();
    } catch (error) {
      this.settings.excludedFolders = previous;
      console.warn("[Bible Study Companion] Could not persist excluded folder:", error);
      failureNotice(`„${clean}“ konnte nicht ausgenommen werden.`, error, "Prüfe die Einstellungen von Hand.");
      return;
    }
    new Notice(
      `${clean} wird nicht mehr nach Bibelstellen durchsucht. ` +
        `Rückgängig unter Einstellungen → Bible Study Companion.`,
      8000,
    );
  }

  /**
   * Records a folder to ignore from the swamped mentions / archive hint banner.
   */
  private async ignoreFolderFromArchiveHint(folder: string): Promise<void> {
    const [clean] = cleanFolderList([folder]);
    if (!clean || this.settings.ignoredArchiveHintFolders.includes(clean)) return;
    const previous = this.settings.ignoredArchiveHintFolders;
    this.settings.ignoredArchiveHintFolders = [...previous, clean];
    try {
      await this.saveSettings();
    } catch (error) {
      this.settings.ignoredArchiveHintFolders = previous;
      console.warn("[Bible Study Companion] Could not persist ignored archive hint folder:", error);
      failureNotice(`Der Hinweis für „${clean}“ konnte nicht ausgeblendet werden.`, error, "Prüfe die Einstellungen von Hand.");
      return;
    }
    new Notice(
      `Hinweis für „${clean}“ wird nicht mehr angezeigt. ` +
        `Rückgängig unter Einstellungen → Bible Study Companion.`,
      8000,
    );
  }

  /** Re-reads the media index and refreshes open views. */
  private async refreshMedia(): Promise<void> {
    if (this.unloaded) return;
    await this.media.reload();
    if (this.unloaded) return;
    this.refreshStudyPanes();
  }

  private leafAt(location: OpenLocation): WorkspaceLeaf | null {
    if (location === "right") return this.app.workspace.getRightLeaf(false);
    if (location === "left") return this.app.workspace.getLeftLeaf(false);
    return this.app.workspace.getLeaf("tab");
  }

  /**
   * Where a leaf sits: in a sidebar or in the main window.
   *
   * Asked via the root of its split, because that is the only thing the leaf
   * itself can say about its place. `getRoot` is missing from the stub in the
   * tests, and from old Obsidian versions — then the place is simply unknown,
   * and `openBible` opens a new view rather than silently reusing a wrong one.
   */
  private locationOf(leaf: WorkspaceLeaf): OpenLocation | null {
    if (typeof leaf.getRoot !== "function") return null;
    const root = leaf.getRoot();
    if (root === this.app.workspace.leftSplit) return "left";
    if (root === this.app.workspace.rightSplit) return "right";
    if (root === this.app.workspace.rootSplit) return "tab";
    return null;
  }

  /**
   * Shows the study pane inside the Bible view (switching to its tab on narrow layouts).
   */
  async openStudy(): Promise<void> {
    if (isLiteMode(this.settings, Platform.isPhone)) {
      new Notice("Im Schlanken Modus nicht verfügbar.");
      return;
    }
    const reader = await this.openBible();
    reader?.showStudyPane();
  }

  /**
   * Looks for an open leaf holding the Bible view.
   * Prefers the sidebars (left or right), otherwise falls back to the first
   * open leaf.
   */
  findOpenBibleLeaf(): WorkspaceLeaf | null {
    if (isLiteMode(this.settings, Platform.isPhone)) return null;
    const leaves = this.app.workspace.getLeavesOfType(BIBLE_VIEW_TYPE);
    if (leaves.length === 0) return null;

    const inSidebar = leaves.find((leaf) => {
      if (typeof leaf.getRoot !== "function") return false;
      const root = leaf.getRoot();
      return root === this.app.workspace.leftSplit || root === this.app.workspace.rightSplit;
    });

    return inSidebar ?? leaves[0] ?? null;
  }

  /**
   * Checks whether a link text resolves to a scripture reference.
   */
  resolveBibleLink(linktext: string): ScriptureRef | null {
    return parseBibleLink(linktext);
  }

  /**
   * Intercepts clicks on scripture links and navigates the open Bible view
   * there instead of opening a new note tab.
   *
   * Through the events only, not through `app.workspace.openLinkText`.
   *
   * That used to be a method swap: remember the original, put our own in
   * place, restore on unload. That does not compose. If a second plugin swaps
   * the same method *after* us, our restore removes their version — and
   * whoever comes after us preserves ours and hands it back on unload, long
   * after the plugin is gone. A click on an ordinary link would then run
   * through code that is no longer loaded.
   *
   * The click itself is enough. Reading view, backlinks, search and hover
   * popovers produce an `a.internal-link`; the live-preview editor does not
   * (see `editorLinkTarget`). What `openLinkText` covered beyond that was
   * popped-out windows; those now get a listener of their own.
   */
  private registerLinkClickInterception(): void {
    if (typeof this.registerDomEvent !== "function") return;

    const mainDoc =
      this.app.workspace.containerEl?.ownerDocument ??
      (typeof activeDocument !== "undefined" ? activeDocument : undefined) ??
      (typeof window !== "undefined" ? window.document : undefined);
    if (mainDoc) this.listenForLinkClicks(mainDoc);
    this.app.workspace.iterateAllLeaves?.((leaf) => {
      const doc = (leaf.view as { containerEl?: HTMLElement } | undefined)?.containerEl?.ownerDocument;
      if (doc) this.listenForLinkClicks(doc);
    });

    // Obsidian lets leaves pop out into their own window. That has its own
    // `document`; a listener on the main window does not reach it.
    this.registerEvent(
      this.app.workspace.on("window-open", (_leaf, win) => {
        if (win?.document) this.listenForLinkClicks(win.document);
      }),
    );
  }

  /** Attaches the click listener to a document. */
  private listenForLinkClicks(doc: Document): void {
    if (typeof doc === "object" && doc !== null) {
      if (this.linkedDocs.has(doc)) return;
      this.linkedDocs.add(doc);
    }
    this.registerDomEvent(
      doc,
      "click",
      (event: MouseEvent) => {
        if (isLiteMode(this.settings, Platform.isPhone)) return;
        if (!shouldInterceptClick(event, this.settings.openLinksInBibleView)) return;

        const target = event.target as HTMLElement | null;
        if (typeof target?.closest !== "function") return;

        const linkEl = findLinkElement(target);
        const editorLinkEl = findEditorLinkElement(target, linkEl);
        if (!linkEl && !editorLinkEl) return;

        const targetText = linkEl
          ? extractLinkTarget(linkEl)
          : this.editorLinkTarget(editorLinkEl!);
        if (!targetText) return;

        const reference = this.resolveBibleLink(targetText);
        if (!reference) return;

        // Stops Obsidian from opening the note tab / raw markdown file.
        event.preventDefault();
        event.stopPropagation();

        void this.showPassage(reference);
      },
      true,
    );
  }

  /**
   * The target of a link clicked in the live-preview editor.
   *
   * The editor draws no `<a>` and no `data-href`. What is on screen is a
   * `span.cm-hmd-internal-link` holding the display text only — for
   * `[[Matthäus 24#14|Mt 24:14]]` just „Mt 24:14“. The selector above looked
   * for anchors alone, so in editing mode every scripture link fell through
   * to Obsidian and opened the chapter file as a note; in reading mode it
   * worked. The target is read back from the source line at the position
   * CodeMirror reports for the span.
   */
  private editorLinkTarget(linkEl: HTMLElement): string | null {
    // A selection ending on the link was a drag; Obsidian does not open it either.
    const selection = linkEl.ownerDocument.getSelection();
    if (
      selection &&
      !selection.isCollapsed &&
      (linkEl.contains(selection.anchorNode) || linkEl.contains(selection.focusNode))
    ) {
      return null;
    }

    const editor = EditorView.findFromDOM(linkEl);
    if (!editor) return null;
    try {
      const pos = editor.posAtDOM(linkEl);
      const line = editor.state.doc.lineAt(pos);
      return wikiLinkTargetAt(line.text, pos - line.from);
    } catch (error) {
      console.warn("[Bible Study Companion] Could not resolve editor link position:", error);
      return null;
    }
  }

  /**
   * Scans the vault for scripture references without a pipe alias and offers
   * to format them.
   *
   * Finding happens against the cache, writing against the file's current
   * state — why those are not the same is explained in
   * `obsidian/pipeMigrationRunner.ts`.
   */
  private async formatBibleLinksInVault(): Promise<void> {
    if (!tryAcquireVaultMigrationLock()) {
      new Notice("Eine Formatierung oder Umwandlung läuft bereits.");
      return;
    }
    let hit: MigrationScan;
    try {
      hit = await withProgressNotice("Vault wird nach Bibelstellen durchsucht …", () =>
        scanVaultForPipes(this.app, this.settings),
      );
    } catch (error) {
      releaseVaultMigrationLock();
      failureNotice("Der Vault konnte nicht durchsucht werden.", error, "Versuche es erneut.");
      return;
    }

    if (hit.total === 0) {
      releaseVaultMigrationLock();
      new Notice("Im Vault wurden keine Bibelstellen ohne Kurznamen gefunden.");
      return;
    }

    const files = hit.affected.length;
    new ConfirmModal(
      this.app,
      {
        title: "Bibelstellen im Vault formatieren",
        text:
          `${groupDigits(hit.total)} ${hit.total === 1 ? "Bibelstellen-Link" : "Bibelstellen-Links"} in ` +
          `${groupDigits(files)} ${files === 1 ? "Notiz" : "Notizen"} ${hit.total === 1 ? "hat" : "haben"} noch keinen Kurznamen, ` +
          `zum Beispiel in ${hit.affected.slice(0, 3).map((h) => `„${h.path.split("/").pop()?.replace(/\.md$/, "")}“`).join(", ")}` +
          `${files > 3 ? " …" : ""}.\n\n` +
          `Sie bekommen ihn als Anzeigetext ([[1. Mose 49#14|1Mo 49:14]]); das Linkziel bleibt, ` +
          `sonst ändert sich nichts. Ein Rückgängig für alle Notizen auf einmal gibt es nicht.`,
        confirmText: "Formatieren",
      },
      () => void this.runFormatting(hit),
      () => {
        releaseVaultMigrationLock();
      },
    ).open();
  }

  /** Writes the confirmed formatting and reports what came of it. */
  private async runFormatting(hit: MigrationScan): Promise<void> {
    let result;
    try {
      result = await withProgressNotice(`${hit.total} Bibelstellen-Links werden formatiert …`, () =>
        applyPipeMigration(this.app, hit),
      );
    } catch (error) {
      failureNotice("Die Formatierung konnte nicht abgeschlossen werden.", error, "Versuche es erneut.");
      return;
    } finally {
      releaseVaultMigrationLock();
    }

    if (result.failed && result.failed.length > 0 && result.written === 0) {
      failureNotice(
        "Die Formatierung konnte nicht geschrieben werden — nichts geändert.",
        result.failed[0].error,
        "Prüfe, ob der Vault beschreibbar ist, und versuche es erneut.",
      );
      return;
    }

    if (result.written === 0) {
      new Notice(
        "Nichts geändert — die gefundenen Notizen wurden inzwischen anderswo " +
          "bearbeitet oder sind schon formatiert.",
        0,
      );
      return;
    }

    const parts = [
      `Fertig: ${result.written} Bibelstellen-Link` +
        `${result.written > 1 ? "e" : ""} in ${result.files} Notizen formatiert.`,
    ];
    // Doing less than announced has to be said, or the user later goes
    // looking for links they believed were formatted.
    if (result.skipped.length > 0) {
      parts.push(
        `${result.skipped.length} Notiz` +
          `${result.skipped.length > 1 ? "en wurden" : " wurde"} ` +
          `übersprungen (inzwischen geändert, gelöscht oder schon formatiert).`,
      );
    }
    if (result.failed && result.failed.length > 0) {
      parts.push(
        `${result.failed.length} Notiz` +
          `${result.failed.length > 1 ? "en konnten" : " konnte"} ` +
          `nicht geschrieben werden.`,
      );
    }
    new Notice(parts.join("\n"), result.failed?.length ? 0 : 8000);
  }
}
