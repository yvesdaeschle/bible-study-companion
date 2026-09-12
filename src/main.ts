import {
  MarkdownView,
  Menu,
  Notice,
  Plugin,
  TFile,
  type TAbstractFile,
  type WorkspaceLeaf,
} from "obsidian";
import type { BibleBook, ScriptureRef } from "./core/types";
import { BIBLE_BOOKS } from "./data/bibleBooks";
import { mergeSettings, type BibleStudySettings, type OpenLocation } from "./core/settings";
import { isInsideBibleFolder, normalizePath } from "./core/pathResolver";
import { scanChapter, mergeStats, formatStats } from "./core/highlightScan";
import { parseReference } from "./core/referenceParser";
import { BibleReaderView, BIBLE_VIEW_TYPE } from "./views/BibleReaderView";
import { BibleStudySettingTab } from "./settings/SettingsTab";
import { VaultVerseIndexer } from "./indexers/VaultVerseIndexer";
import { MediaIndexManager } from "./indexers/MediaIndexManager";
import { createTransclusionProcessor } from "./render/TransclusionProcessor";
import { createLivePreviewEmbeds } from "./editor/livePreviewEmbeds";
import { QuickInsertModal } from "./modals/QuickInsertModal";
import { hidePopover } from "./ui/Popover";
import { parseBibleLink, addPipesToMarkdown } from "./core/pipeMigration";
import {
  scanVaultForPipes,
  applyPipeMigration,
  type MigrationScan,
} from "./obsidian/pipeMigrationRunner";
import { ConfirmModal } from "./modals/ConfirmModal";
import { HOVER_SOURCE } from "./views/hoverPreview";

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

  override async onload(): Promise<void> {
    await this.loadSettings();

    this.indexer = new VaultVerseIndexer(this.app, () => this.settings);
    for (const event of this.indexer.events()) this.registerEvent(event);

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
    const betrifftIndex = (file: TAbstractFile, alterPfad?: string): boolean =>
      this.media.isIndexFile(file.path) ||
      (alterPfad !== undefined && this.media.isIndexFile(alterPfad));

    // Registered individually rather than in a loop: `vault.on` is overloaded
    // per event name and does not accept a union type.
    this.registerEvent(
      this.app.vault.on("modify", (file) => {
        if (betrifftIndex(file)) void this.refreshMedia();
      }),
    );
    this.registerEvent(
      this.app.vault.on("create", (file) => {
        if (betrifftIndex(file)) void this.refreshMedia();
      }),
    );
    this.registerEvent(
      this.app.vault.on("delete", (file) => {
        if (betrifftIndex(file)) void this.refreshMedia();
      }),
    );
    this.registerEvent(
      this.app.vault.on("rename", (file, alterPfad) => {
        if (betrifftIndex(file, alterPfad)) void this.refreshMedia();
      }),
    );

    this.registerView(
      BIBLE_VIEW_TYPE,
      (leaf: WorkspaceLeaf) =>
        new BibleReaderView(leaf, () => this.settings, this.indexer, this.media, (folder) =>
          this.excludeFolder2(folder),
        ),
    );

    // The first pass waits until Obsidian has read the vault — before that
    // getMarkdownFiles() returns only a part of it.
    this.app.workspace.onLayoutReady(() => {
      this.lastIndexed = this.indexRelevanteEinstellungen();
      this.lastDrawn = this.viewRelevantSettings();
      void this.indexer.buildAll();
      void this.media.reload();
    });

    const ribbon = this.addRibbonIcon("book-open", "Bibel öffnen", () => {
      void this.openBible();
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
    ribbon.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      const menu = new Menu();
      const entries: [OpenLocation, string, string][] = [
        ["right", "Rechte Seitenleiste", "panel-right"],
        ["tab", "Hauptfenster / Tab", "layout"],
        ["left", "Linke Seitenleiste", "panel-left"],
      ];
      for (const [ort, beschriftung, symbol] of entries) {
        menu.addItem((entry) =>
          entry
            .setTitle(`Bibel öffnen: ${beschriftung}`)
            .setIcon(symbol)
            .onClick(() => void this.openBible(ort)),
        );
      }
      menu.addSeparator();
      menu.addItem((entry) =>
        entry
          .setTitle("Bibelstelle suchen / einfügen")
          .setIcon("search")
          .onClick(() => this.openQuickInsert()),
      );
      menu.showAtMouseEvent(event);
    });

    this.addCommand({
      id: "open-bible",
      name: "Bibel öffnen",
      callback: () => void this.openBible(),
    });

    this.addCommand({
      id: "open-bible-at-selection",
      name: "Markierte Bibelstelle in der Bibel öffnen",
      editorCheckCallback: (check, editor) => {
        const selection = editor.getSelection().trim();
        const reference = selection ? parseReference(selection) : null;
        if (!reference) return false;
        if (check) return true;
        void this.showRef(reference.book, reference.chapter, reference.startVerse);
        return true;
      },
    });

    this.addCommand({
      id: "quick-insert",
      name: "Bibelstelle suchen / einfügen",
      // Deliberately without a default: a shipped shortcut easily collides
      // with what the user or another plugin already occupies. Under
      // Settings → Hotkeys it can be set in one move.
      callback: () => this.openQuickInsert(),
    });

    this.addCommand({
      id: "scan-highlights",
      name: "Markierungen im Bibelordner zählen",
      callback: () => void this.countHighlights2(),
    });

    this.addCommand({
      id: "add-pipes-active-note",
      name: "Bibelstellen in aktiver Notiz mit Pipe-Aliasen versehen",
      editorCallback: (editor) => {
        const content = editor.getValue();
        const { updated, replacements } = addPipesToMarkdown(content);
        if (replacements === 0) {
          new Notice("Keine Bibelstellen ohne Pipe-Alias gefunden.");
          return;
        }
        editor.setValue(updated);
        new Notice(
          `${replacements} Bibelstellen-Link${replacements > 1 ? "e" : ""} mit Pipe-Alias versehen.`,
        );
      },
    });

    this.addCommand({
      id: "add-pipes-vault",
      name: "Bibelstellen-Links im gesamten Vault mit Pipe-Aliasen versehen",
      callback: () => void this.formatiereBibelLinksImVault(),
    });

    this.registriereLinkKlickInterception();

    // Right-click on a Bible file in the file tree.
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (!(file instanceof TFile)) return;
        if (!isInsideBibleFolder(file.path, this.settings.bibleFolder)) return;
        const position = this.refFromPath(file.path);
        if (!position) return;

        menu.addItem((entry) =>
          entry
            .setTitle("In der Bibel öffnen")
            .setIcon("book-open")
            .onClick(() => void this.showRef(position.book, position.chapter, null)),
        );
      }),
    );

    // Obsidian does not render verse ranges in embeds itself. Both routes are
    // needed: the post-processor applies in reading view, the CodeMirror
    // plugin in live preview. Obsidian's embed widget in the editor does not
    // run through the post-processors.
    const openInReader = (ref: ScriptureRef) =>
      void this.showRef(ref.book, ref.chapter, ref.startVerse);

    this.registerMarkdownPostProcessor(
      createTransclusionProcessor(this.app, () => this.settings, openInReader),
    );
    this.registerEditorExtension(
      createLivePreviewEmbeds(this.app, () => this.settings, openInReader),
    );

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

    this.addSettingTab(new BibleStudySettingTab(this.app, this));
  }

  override onunload(): void {
    if (this.rebuildTimer !== null) window.clearTimeout(this.rebuildTimer);
    this.indexer?.dispose();
    this.media?.dispose();
    // The menu hangs off document.body, not off the view. If the plugin is
    // disabled while a menu is open, it would stay behind along with its
    // global listeners.
    hidePopover();
    // The view cleans up in onClose; Obsidian removes the leaves.
  }

  async loadSettings(): Promise<void> {
    this.settings = mergeSettings(await this.loadData());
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

    // Wait a moment first: while typing the next keystroke follows at once.
    if (this.rebuildTimer !== null) window.clearTimeout(this.rebuildTimer);
    this.rebuildTimer = window.setTimeout(() => {
      this.rebuildTimer = null;
      this.ziehenNach();
    }, 400);
  }

  /**
   * Catches up on whatever really changed since last time.
   *
   * Two separate comparisons: the view depends on different fields than the
   * index, and a pass over the whole vault is orders of magnitude more
   * expensive than a redraw.
   */
  private ziehenNach(): void {
    const forView = this.viewRelevantSettings();
    if (forView !== this.lastDrawn) {
      this.lastDrawn = forView;
      // The reading position must not be lost in the process — the view takes
      // care of that itself.
      for (const leaf of this.app.workspace.getLeavesOfType(BIBLE_VIEW_TYPE)) {
        if (leaf.view instanceof BibleReaderView) void leaf.view.refresh();
      }
    }

    const forIndex = this.indexRelevanteEinstellungen();
    if (forIndex !== this.lastIndexed) {
      this.lastIndexed = forIndex;
      void this.indexer.buildAll();
      void this.media.reload();
    }
  }

  private rebuildTimer: number | null = null;

  /** Everything whose change requires the index to be rebuilt. */
  private indexRelevanteEinstellungen(): string {
    return [
      this.settings.bibleFolder,
      this.settings.studyNotesFolder,
      this.settings.mediaIndexPath,
      this.settings.excludedFolders.join("\u0001"),
    ].join("\u0000");
  }

  /** Everything whose change requires the Bible view to redraw. */
  private viewRelevantSettings(): string {
    return [this.settings.bibleFolder, this.settings.language].join("\u0000");
  }

  /** Opens the Bible view and brings it to the front. */
  async openBible(ort: OpenLocation = this.settings.defaultOpenLocation): Promise<BibleReaderView | null> {
    const existing = this.app.workspace.getLeavesOfType(BIBLE_VIEW_TYPE)[0];
    if (existing) {
      await this.app.workspace.revealLeaf(existing);
      return existing.view instanceof BibleReaderView ? existing.view : null;
    }

    const leaf = this.getLeaf2(ort);
    if (!leaf) {
      new Notice("Die Bibel-Ansicht konnte nicht geöffnet werden.");
      return null;
    }

    await leaf.setViewState({ type: BIBLE_VIEW_TYPE, active: true });
    await this.app.workspace.revealLeaf(leaf);
    return leaf.view instanceof BibleReaderView ? leaf.view : null;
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
    const vorbelegung = selection && parseReference(selection) ? selection : "";

    new QuickInsertModal(
      this.app,
      () => this.settings,
      (reference) => void this.showRef(reference.book, reference.chapter, reference.startVerse),
      vorbelegung,
    ).open();
  }

  /** Opens the Bible view and jumps to a particular reference. */
  async showRef(book: BibleBook, chapter: number, verse: number | null): Promise<void> {
    const view = await this.openBible();
    await view?.gotoPosition(book, chapter, verse);
  }

  /**
   * Counts every highlight in the Bible folder.
   *
   * The same route a later format migration will take: walk every chapter
   * file, send each verse through the codec. Today it only counts; later it
   * will write back.
   */
  private async countHighlights2(): Promise<void> {
    const files = this.app.vault
      .getMarkdownFiles()
      .filter((file) => isInsideBibleFolder(file.path, this.settings.bibleFolder));

    if (files.length === 0) {
      new Notice(`Keine Dateien in ${this.settings.bibleFolder} gefunden.`);
      return;
    }

    const parts = [];
    for (const file of files) {
      parts.push(scanChapter(await this.app.vault.cachedRead(file)));
    }

    const total = mergeStats(parts);
    new Notice(`${files.length} Kapiteldateien geprüft\n${formatStats(total)}`, 10000);
  }

  /**
   * Excludes a folder from the mention search.
   *
   * The setting has existed for a long time; it just ships empty, and nothing
   * in the program said it was there. Measured against a real vault: of 9458
   * scripture references found, 9356 came from a OneNote import. The study
   * pane now offers the exclusion where that becomes apparent — here it is
   * only recorded.
   */
  private async excludeFolder2(folder: string): Promise<void> {
    if (this.settings.excludedFolders.includes(folder)) return;
    this.settings.excludedFolders = [...this.settings.excludedFolders, folder];
    await this.saveSettings();
    new Notice(
      `${folder} wird nicht mehr nach Bibelstellen durchsucht. ` +
        `Rückgängig unter Einstellungen → Bible Study Companion.`,
      8000,
    );
  }

  /** Re-reads the media index and refreshes open views. */
  private async refreshMedia(): Promise<void> {
    await this.media.reload();
    for (const leaf of this.app.workspace.getLeavesOfType(BIBLE_VIEW_TYPE)) {
      if (leaf.view instanceof BibleReaderView) void leaf.view.refreshStudy();
    }
  }

  private getLeaf2(ort: OpenLocation): WorkspaceLeaf | null {
    if (ort === "right") return this.app.workspace.getRightLeaf(false);
    if (ort === "left") return this.app.workspace.getLeftLeaf(false);
    return this.app.workspace.getLeaf("tab");
  }

  /**
   * Derives the scripture reference from a vault path.
   *
   * The filename already carries it ("1. Mose 49.md"); for single-chapter
   * books only the book name stands there.
   */
  private refFromPath(path: string): { book: BibleBook; chapter: number } | null {
    const name = normalizePath(path).split("/").pop()?.replace(/\.md$/i, "") ?? "";
    const reference = parseReference(name);
    if (reference) return { book: reference.book, chapter: reference.chapter };

    // No chapter number in the name: a single-chapter book or a book overview.
    const match = BIBLE_BOOKS.find((b) => normalizePath(b.name) === name);
    return match ? { book: match, chapter: 1 } : null;
  }

  /**
   * Looks for an open leaf holding the Bible view.
   * Prefers the sidebars (left or right), otherwise falls back to the first
   * open leaf.
   */
  findOpenBibleLeaf(): WorkspaceLeaf | null {
    const leaves = this.app.workspace.getLeavesOfType(BIBLE_VIEW_TYPE);
    if (leaves.length === 0) return null;

    const inSidebar = leaves.find((leaf) => {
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
   * The click itself is enough: every surface that shows internal links —
   * editor, reading view, backlinks, search, hover popovers — produces an
   * `a.internal-link` for it. What `openLinkText` covered beyond that was
   * popped-out windows; those now get a listener of their own.
   */
  private registriereLinkKlickInterception(): void {
    if (typeof this.registerDomEvent !== "function") return;

    if (typeof document !== "undefined") this.listenForLinkClicks(document);

    // Obsidian lets leaves pop out into their own window. That has its own
    // `document`; a listener on the main window does not reach it.
    this.registerEvent(
      this.app.workspace.on("window-open", (_blatt, win) => {
        if (win?.document) this.listenForLinkClicks(win.document);
      }),
    );
  }

  /** Attaches the click listener to a document. */
  private listenForLinkClicks(doc: Document): void {
    this.registerDomEvent(
      doc,
      "click",
      (event: MouseEvent) => {
        if (!this.settings.openLinksInBibleView) return;

        /*
         * Modifier keys and secondary buttons belong to Obsidian.
         *
         * Ctrl/Cmd opens in a new tab, Alt in a new window, Shift in a split.
         * Shift was missing here — anyone deliberately putting a scripture
         * reference beside their note instead saw it jump in the sidebar.
         */
        if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) {
          return;
        }
        if (event.button !== 0) return;

        // The cheapest question first: was this an internal link at all?
        // That falls through immediately for almost every click in the app.
        const target = event.target as HTMLElement | null;
        const linkEl = target?.closest("a.internal-link, a.cm-underline[data-href]");
        if (!linkEl) return;

        // Then: is there a view that could take it at all? That too is
        // cheaper than parsing the reference.
        const bibleLeaf = this.findOpenBibleLeaf();
        if (!bibleLeaf || !(bibleLeaf.view instanceof BibleReaderView)) return;

        const zielText = linkEl.getAttribute("data-href") || linkEl.getAttribute("href");
        if (!zielText) return;

        const reference = this.resolveBibleLink(zielText);
        if (!reference) return;

        // Stops Obsidian from also opening a tab beside it.
        event.preventDefault();
        event.stopPropagation();

        const view = bibleLeaf.view;
        void (async () => {
          await this.app.workspace.revealLeaf(bibleLeaf);
          await view.gotoPosition(reference.book, reference.chapter, reference.startVerse);
        })();
      },
      true,
    );
  }

  /**
   * Scans the vault for scripture references without a pipe alias and offers
   * to format them.
   *
   * Finding happens against the cache, writing against the file's current
   * state — why those are not the same is explained in
   * `obsidian/pipeMigrationRunner.ts`.
   */
  private async formatiereBibelLinksImVault(): Promise<void> {
    const hit = await scanVaultForPipes(this.app, this.settings.bibleFolder);

    if (hit.total === 0) {
      new Notice("Im Vault wurden keine Bibelstellen ohne Pipe-Alias gefunden.");
      return;
    }

    const files = hit.affected.length;
    new ConfirmModal(
      this.app,
      {
        title: "Bibelstellen im Vault formatieren",
        text:
          `Es wurden ${hit.total} Bibelstellen-Links in ${files} Notizen gefunden, ` +
          `die noch keinen Kurznamen-Alias haben.\n\n` +
          `Möchtest du diese Links jetzt mit Pipe-Aliasen ` +
          `(z. B. [[1. Mose 49#14|1Mo 49:14]]) versehen?`,
        confirmLabel: "Jetzt formatieren",
      },
      () => void this.runFormatting(hit),
    ).open();
  }

  /** Writes the confirmed formatting and reports what came of it. */
  private async runFormatting(hit: MigrationScan): Promise<void> {
    const ergebnis = await applyPipeMigration(this.app, hit);

    if (ergebnis.written === 0) {
      new Notice(
        "Nichts geändert — die gefundenen Notizen wurden inzwischen anderswo " +
          "bearbeitet oder sind schon formatiert.",
        8000,
      );
      return;
    }

    const parts = [
      `Fertig: ${ergebnis.written} Bibelstellen-Link` +
        `${ergebnis.written > 1 ? "e" : ""} in ${ergebnis.files} Notizen formatiert.`,
    ];
    // Doing less than announced has to be said, or the user later goes
    // looking for links they believed were formatted.
    if (ergebnis.skipped.length > 0) {
      parts.push(
        `${ergebnis.skipped.length} Notiz` +
          `${ergebnis.skipped.length > 1 ? "en wurden" : " wurde"} ` +
          `übersprungen (inzwischen geändert, gelöscht oder schon formatiert).`,
      );
    }
    new Notice(parts.join("\n"), 8000);
  }
}
