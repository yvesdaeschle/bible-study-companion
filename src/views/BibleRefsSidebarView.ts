import {
  ItemView,
  WorkspaceLeaf,
  MarkdownView,
  setIcon,
  TFile,
  type TAbstractFile,
  type Editor,
  type MarkdownFileInfo,
  type ViewStateResult,
} from "obsidian";
import type { VaultVerseIndexer } from "../indexers/VaultVerseIndexer";
import type { MediaIndexManager } from "../indexers/MediaIndexManager";
import type { BibleStudySettings } from "../core/settings";
import { DEFAULT_BIBLE_FOLDER, samePath } from "../core/pathResolver";
import { formatRef } from "../core/referenceParser";
import { findMentions } from "../core/mentionScanner";
import { buildNoteReferences, type NoteReference } from "../core/noteReferenceList";
import type { Lane } from "../core/mentionLanes";
import { findChapterFile, findFile, lastVerseResolver } from "../obsidian/vaultAccess";
import type { LastVerseOf } from "../core/refRange";
import { openNote } from "../obsidian/noteManager";
import { VIEW_NAMES } from "../core/uiNames";
import { drawViewHeader } from "./viewHeader";
import type { ViewServices } from "./services";
import { RefsViewStateCache } from "../core/refsViewStateCache";
import { StudyPane } from "./StudyPane";
import type { PassageVerse } from "./passage";
import { hidePopover, showPopover } from "../ui/Popover";
import { copyWithNotice } from "../ui/clipboard";
import { CountBadges } from "./refsCounts";
import { drawRefsPassage, readPassage } from "./refsPassage";
import { headingsKey, lanesOf, readNoteText } from "./refsScan";
import { RefsSelectionMenu, selectedVerses, showRefsVerseMenu, type RefsMenuHost } from "./refsMenus";

export const BIBLE_REFS_SIDEBAR_VIEW_TYPE = "bible-refs-sidebar-view";

/** Numbers each sidebar instance so multiple open panes never share DOM IDs. */
let sidebarSerial = 0;

/** One reference row of the list on screen, kept from the draw so nothing has to find it again. */
interface DrawnRow {
  laneKey: string;
  refKey: string;
  ref: NoteReference;
  row: HTMLElement;
  item: HTMLElement;
  countEl: HTMLElement;
  countBtn: HTMLButtonElement | null;
  passageHost: HTMLElement;
  studyHost: HTMLElement;
  /** Counts loads of the passage; a load belongs to one. */
  passageRun: number;
  /** The passage's verses as drawn, by `chapter:verse` — a passage can run over a chapter's end. */
  verses: Map<string, PassageVerse>;
}

/**
 * „Bibelstellen in Notiz“ — every Bible passage of the active note, and for the
 * one you open: its text as the reader draws it, and below it the same
 * „Persönliches Studium“ as beside the reader, with notes to write and edit.
 *
 * One click per passage. It used to take four — lane, passage, „Bibeltext“ or
 * „Studienmaterial anzeigen“, then each section — and showed a plain paragraph
 * without menus, and notes only to read.
 *
 * There is one study pane at a time: it moves to the passage opened last. Two
 * open editors on the same verse would write over each other's baseline.
 */
export class BibleRefsSidebarView extends ItemView {
  private readonly instanceId = String(++sidebarSerial);
  private closed = false;
  private scanRun = 0;
  private focusRun = 0;
  private pendingTimer: number | null = null;
  private unsubs: (() => void)[] = [];
  private unsubSelectionDoc: (() => void) | null = null;
  private unsubWindowMigrated: (() => void) | null = null;
  private currentFile: TFile | null = null;
  private currentReferences: NoteReference[] = [];
  private currentLanes: Lane[] = [];
  private lastScannedContent: string | null = null;
  /** The note's headings as last scanned (see `headingsKey`). */
  private lastScannedHeadings: string | null = null;

  private collapsedLanes = new Set<string>();
  private expandedRefs = new Map<string, Set<string>>();
  /** The passage that holds the study pane, and its verse. */
  private focused: { lane: string; ref: string; verse: number; chapter?: number } | null = null;
  private targetScrollTop = 0;
  private isRestoringScroll = false;
  /** Path the in-memory state belongs to; can differ from currentFile while a scan is in flight. */
  private stateOwner: string | null = null;
  private resizeObserver?: ResizeObserver;
  private onScrollBound?: () => void;
  private onMouseDownBound?: (e: MouseEvent) => void;
  private onMouseUpBound?: () => void;
  private expandAllBtn: HTMLButtonElement | null = null;
  private isExpandingAll = false;
  private isCollapsingAll = false;
  private readonly stateCache: RefsViewStateCache;

  /** Every reference row of the list on screen, by host key; replaced whole at each draw. */
  private rows = new Map<string, DrawnRow>();
  /** Counts draws of the list, the empty state and the inactive state; a load belongs to one. */
  private renderGeneration = 0;
  /** The study pane, while a passage holds it. */
  private pane: StudyPane | null = null;
  private paneRow: DrawnRow | null = null;
  protected indexer?: VaultVerseIndexer;
  protected media?: MediaIndexManager;
  private readonly settings?: () => BibleStudySettings;
  private readonly excludeFolder?: (folder: string) => Promise<void>;
  private readonly ignoreArchiveFolder?: (folder: string) => Promise<void>;
  private readonly onOpenRef?: (ref: NoteReference) => void | Promise<void>;
  private readonly persistSettings?: () => Promise<void>;
  /** Fills the count beside each passage. */
  private readonly counts: CountBadges;
  /** The menu over a selection in a passage — once per selection. */
  private readonly selectionMenu = new RefsSelectionMenu();
  private selectionTimer: number | null = null;

  /** Every service is optional here: the view shows what it is given and nothing else. */
  constructor(leaf: WorkspaceLeaf, services: Partial<ViewServices> = {}) {
    super(leaf);
    this.indexer = services.indexer;
    this.media = services.media;
    this.settings = services.settings;
    this.excludeFolder = services.excludeFolder;
    this.ignoreArchiveFolder = services.ignoreArchiveFolder;
    this.onOpenRef = services.showRef;
    this.persistSettings = services.persistSettings;
    this.stateCache = services.refsStateCache ?? new RefsViewStateCache(50);
    this.counts = new CountBadges({
      indexer: this.indexer,
      media: this.media,
      lastVerseOf: (book, chapter) => this.lastVerseOf(book, chapter),
      ownPath: () => this.currentFile?.path,
    });
  }

  override getViewType(): string {
    return BIBLE_REFS_SIDEBAR_VIEW_TYPE;
  }

  override getDisplayText(): string {
    return VIEW_NAMES.refs;
  }

  override getIcon(): string {
    return "book-marked";
  }

  getCurrentFile(): TFile | null {
    return this.currentFile;
  }

  getCurrentReferences(): NoteReference[] {
    return this.currentReferences;
  }

  getCurrentLanes(): Lane[] {
    return this.currentLanes;
  }

  getScanRun(): number {
    return this.scanRun;
  }

  /** The study pane on screen, if a passage holds one — for checks from outside. */
  getStudyPane(): StudyPane | null {
    return this.pane;
  }

  override getState(): Record<string, unknown> {
    this.saveCurrentState();
    return {
      currentFilePath: this.currentFile?.path ?? null,
    };
  }

  override async setState(state: unknown, result: ViewStateResult): Promise<void> {
    await super.setState(state, result);
    if (this.closed) return;
    const s = state as { currentFilePath?: string | null } | null;
    // The note open now wins over the one remembered (M3). Obsidian loads a
    // panel late, when it is first shown; the remembered note then replaced the
    // active one the panel had just drawn. It stays the fallback for a start
    // where no note is active.
    const active = this.app.workspace?.getActiveFile?.();
    if (active && active.extension === "md") {
      await this.rescan(true, active);
      return;
    }
    if (s?.currentFilePath) {
      const file = findFile(this.app, s.currentFilePath);
      if (file && file.extension === "md") {
        await this.rescan(true, file);
      }
    }
  }

  getStateCache(): RefsViewStateCache {
    return this.stateCache;
  }

  override async onOpen(): Promise<void> {
    this.closed = false;
    const onLeafChange = (leaf?: WorkspaceLeaf | null) => {
      // If the leaf that became active is this sidebar view itself, do not rescan!
      // Doing so destroys the DOM element under the cursor during mousedown, dropping the click event.
      if (leaf === this.leaf || (leaf && leaf.view === this)) {
        this.saveCurrentState();
        return;
      }
      const leafFile = leaf?.view instanceof MarkdownView ? leaf.view.file : null;
      const target = leafFile ?? this.app.workspace?.getActiveFile?.() ?? null;
      void this.rescan(true, target);
    };

    const onFileOpen = (file?: TFile | null) => {
      void this.rescan(true, file);
    };

    const onEditorChange = (_editor: Editor, info?: MarkdownFileInfo) => {
      const file = info?.file ?? this.resolveActiveFile();
      this.scheduleDebouncedRescan(file);
    };

    const onVaultModify = (abstractFile: TAbstractFile) => {
      if (this.currentFile && samePath(abstractFile?.path, this.currentFile.path)) {
        this.scheduleDebouncedRescan(this.currentFile);
      }
    };

    const onMetadataChange = (file: TFile) => {
      if (this.currentFile && samePath(file?.path, this.currentFile.path)) {
        this.scheduleDebouncedRescan(file);
      }
    };

    this.onScrollBound = () => {
      if (this.isRestoringScroll) return;
      // A hidden panel reports scrollTop 0; that is not where the user was.
      if (this.isVisible() && this.currentFile?.path === this.stateOwner) {
        this.targetScrollTop = this.contentEl.scrollTop ?? 0;
      }
      if (this.currentFile) {
        this.saveCurrentState();
      }
    };
    this.contentEl.addEventListener("scroll", this.onScrollBound);

    // A panel that was hidden (collapsed sidebar, background tab, closed mobile
    // drawer) comes back scrolled to the top; put it back where the user left it.
    const Observer =
      (this.win as Window & { ResizeObserver?: typeof ResizeObserver }).ResizeObserver ??
      (typeof ResizeObserver !== "undefined" ? ResizeObserver : undefined);
    if (typeof Observer === "function") {
      this.resizeObserver = new Observer(() => this.restoreLostScroll());
      this.resizeObserver.observe(this.contentEl);
    }

    // Save state eagerly on any link click inside the sidebar: the active leaf
    // changes to this view itself then, and the rescan that would save is skipped.
    this.onMouseDownBound = (e: MouseEvent) => {
      if (e.button !== 0) return;
      const target = e.target as Element | null;
      if (!target) return;
      const link = target.closest("a.internal-link, a[data-href], .metadata-link-inner[data-href]");
      if (link && this.currentFile) {
        this.saveCurrentState();
      }
    };
    this.contentEl.addEventListener("mousedown", this.onMouseDownBound, { capture: true });

    // A selection in a passage opens the same menu as in the reader. The mouse
    // release ends it on a computer; on a tablet only `selectionchange` reports.
    this.onMouseUpBound = () => this.scheduleSelectionCheck(0);
    this.contentEl.addEventListener("mouseup", this.onMouseUpBound);
    const bindSelectionListener = () => {
      this.unsubSelectionDoc?.();
      this.unsubSelectionDoc = null;
      const doc = this.contentEl.ownerDocument;
      if (doc?.addEventListener) {
        const onSelectionChange = () => this.scheduleSelectionCheck(300);
        doc.addEventListener("selectionchange", onSelectionChange);
        this.unsubSelectionDoc = () => doc.removeEventListener("selectionchange", onSelectionChange);
      }
    };
    bindSelectionListener();
    const migratable = this.contentEl as HTMLElement & { onWindowMigrated?: (cb: (win: Window) => void) => () => void };
    if (typeof migratable.onWindowMigrated === "function") {
      this.unsubWindowMigrated = migratable.onWindowMigrated(() => {
        bindSelectionListener();
      });
    }

    const ws = this.app.workspace;
    if (ws) {
      this.registerEvent(ws.on("active-leaf-change", onLeafChange));
      this.registerEvent(ws.on("file-open", onFileOpen));
      this.registerEvent(ws.on("editor-change", onEditorChange));
    }

    if (this.app.vault?.on) {
      this.registerEvent(this.app.vault.on("modify", onVaultModify));
    }

    if (this.app.metadataCache?.on) {
      this.registerEvent(this.app.metadataCache.on("changed", onMetadataChange));
    }

    if (this.indexer) {
      const unsubIndex = this.indexer.onUpdate(() => void this.refreshExpanded());
      this.unsubs.push(unsubIndex);
    }

    const initialFile = this.resolveActiveFile();
    if (initialFile && initialFile.extension === "md") {
      await this.rescan(true, initialFile);
    } else {
      this.renderInactiveState();
    }

    ws?.onLayoutReady?.(() => {
      if (this.closed) return;
      const file = this.resolveActiveFile();
      if (file && file.extension === "md") {
        void this.rescan(true, file);
      }
    });
  }

  override async onClose(): Promise<void> {
    this.closed = true;
    if (this.pendingTimer !== null) {
      this.win.clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
    }
    if (this.selectionTimer !== null) {
      this.win.clearTimeout(this.selectionTimer);
      this.selectionTimer = null;
    }
    this.unsubWindowMigrated?.();
    this.unsubWindowMigrated = null;
    this.unsubSelectionDoc?.();
    this.unsubSelectionDoc = null;
    if (this.onScrollBound) {
      this.contentEl.removeEventListener("scroll", this.onScrollBound);
      this.onScrollBound = undefined;
    }
    if (this.onMouseDownBound) {
      this.contentEl.removeEventListener("mousedown", this.onMouseDownBound, { capture: true });
      this.onMouseDownBound = undefined;
    }
    if (this.onMouseUpBound) {
      this.contentEl.removeEventListener("mouseup", this.onMouseUpBound);
      this.onMouseUpBound = undefined;
    }
    this.resizeObserver?.disconnect();
    this.resizeObserver = undefined;
    for (const unsub of this.unsubs) unsub();
    this.unsubs = [];
    this.saveCurrentState();
    this.closeStudy();
    this.stateOwner = null;
    this.discardDrawn();
    this.collapsedLanes.clear();
    this.expandedRefs.clear();
    this.focused = null;
    this.targetScrollTop = 0;
    this.currentFile = null;
    this.currentReferences = [];
    this.currentLanes = [];
    this.lastScannedContent = null;
    this.lastScannedHeadings = null;
    this.drawnShape = null;
    this.drawnPath = null;
    this.contentEl.style.minHeight = "";
    hidePopover();
    this.contentEl.empty();
  }

  private get win(): Window {
    return this.contentEl.ownerDocument?.defaultView ?? window;
  }

  private isVisible(): boolean {
    const el = this.contentEl as HTMLElement & { isShown?: () => boolean };
    return typeof el.isShown === "function" ? el.isShown() : true;
  }

  private restoreLostScroll(): void {
    if (!this.currentFile || this.isRestoringScroll || !this.isVisible()) return;
    if (this.currentFile.path !== this.stateOwner) return;
    if (this.targetScrollTop > 0 && (this.contentEl.scrollTop ?? 0) === 0) {
      this.contentEl.scrollTop = this.targetScrollTop;
    }
  }

  private saveCurrentState(): void {
    const owner = this.stateOwner;
    if (!owner) return;

    // The live scroll position is only trustworthy when the DOM shows the owner's
    // note and the panel is on screen; otherwise keep the last known position.
    const live = !this.isRestoringScroll && this.currentFile?.path === owner && this.isVisible();
    const scrollTop = live ? (this.contentEl.scrollTop ?? 0) : this.targetScrollTop;

    const expandedRefs: Record<string, string[]> = {};
    for (const [lKey, refSet] of this.expandedRefs.entries()) {
      if (refSet.size > 0) expandedRefs[lKey] = Array.from(refSet);
    }

    this.stateCache.set(owner, {
      collapsedLanes: Array.from(this.collapsedLanes),
      expandedRefs,
      focused: this.focused,
      scrollTop,
    });
  }

  private restoreSavedState(path: string): void {
    this.collapsedLanes.clear();
    this.expandedRefs.clear();
    this.focused = null;
    this.targetScrollTop = 0;
    this.stateOwner = path;

    const saved = this.stateCache.get(path);
    if (!saved) return;
    for (const lane of saved.collapsedLanes ?? []) this.collapsedLanes.add(lane);
    for (const [lKey, refKeys] of Object.entries(saved.expandedRefs ?? {})) {
      this.expandedRefs.set(lKey, new Set(refKeys));
    }
    this.focused = saved.focused ?? null;
    this.targetScrollTop = saved.scrollTop ?? 0;
  }

  /** Keys of the lanes drawn last, by lane (see `laneKeys`). */
  private laneKeyOf = new Map<Lane, string>();

  private laneKey(lane: Lane): string {
    return this.laneKeyOf.get(lane) ?? lane.heading ?? "__no_section__";
  }

  private refKey(ref: NoteReference): string {
    const end = ref.endChapter === undefined ? `${ref.endVerse}` : `${ref.endChapter}:${ref.endVerse}`;
    return `${ref.book.number}:${ref.chapter}:${ref.startVerse}:${end}`;
  }

  /** Where each chapter of a passage across chapters ends, from the chapter files' headings. */
  private get lastVerseOf(): LastVerseOf {
    return lastVerseResolver(this.app, () => this.settings?.()?.bibleFolder ?? DEFAULT_BIBLE_FOLDER);
  }

  private hostKey(laneKey: string, refKey: string): string {
    return `${laneKey}:${refKey}`;
  }

  isRefExpanded(laneKey: string, refKey: string): boolean {
    return this.expandedRefs.get(laneKey)?.has(refKey) ?? false;
  }

  private setRefExpanded(laneKey: string, refKey: string, expanded: boolean): void {
    let set = this.expandedRefs.get(laneKey);
    if (!set) {
      set = new Set<string>();
      this.expandedRefs.set(laneKey, set);
    }
    if (expanded) {
      set.add(refKey);
    } else {
      set.delete(refKey);
      if (set.size === 0) this.expandedRefs.delete(laneKey);
    }
  }

  /**
   * The list on screen is about to be replaced (or is gone): its row records
   * are dropped, and every load still running for it loses its claim on the tree.
   * The study pane must have been closed before (`closeStudy`).
   */
  private discardDrawn(): void {
    this.renderGeneration++;
    this.focusRun++;
    this.rows.clear();
    this.expandAllBtn = null;
    this.isExpandingAll = false;
    this.isCollapsingAll = false;
  }

  /**
   * Resolves the markdown file that should be displayed in the sidebar.
   * Checks the explicit targetFile, the workspace's active file, and the active Markdown view.
   * Falls back to the retained currentFile (focus shifted to non-file UI) before
   * guessing from any other open markdown leaf, so an unrelated background note
   * is never preferred over the note the sidebar was already showing.
   */
  private resolveActiveFile(targetFile?: TFile | null): TFile | null {
    if (targetFile && targetFile.extension === "md") {
      return targetFile;
    }

    const wsFile = this.app.workspace?.getActiveFile?.();
    if (wsFile && wsFile.extension === "md") {
      return wsFile;
    }

    const activeView = this.app.workspace?.getActiveViewOfType?.(MarkdownView);
    if (activeView?.file && activeView.file.extension === "md") {
      return activeView.file;
    }

    if (this.currentFile) {
      return this.currentFile;
    }

    const leaves = this.app.workspace?.getLeavesOfType?.("markdown") ?? [];
    for (const leaf of leaves) {
      if (leaf.view instanceof MarkdownView && leaf.view.file && leaf.view.file.extension === "md") {
        return leaf.view.file;
      }
    }

    return null;
  }

  private scheduleDebouncedRescan(targetFile?: TFile | null): void {
    if (this.pendingTimer !== null) {
      this.win.clearTimeout(this.pendingTimer);
    }
    this.pendingTimer = this.win.setTimeout(() => {
      this.pendingTimer = null;
      void this.rescan(false, targetFile);
    }, 250);
  }

  /**
   * Rescans the active note.
   *
   * @param immediate Whether this is an immediate scan cancelling any pending debounce timer.
   * @param targetFile Optional explicit file to scan.
   * @param force Whether to force re-rendering even if content has not changed.
   */
  async rescan(immediate = true, targetFile?: TFile | null, force = false): Promise<void> {
    if (this.closed) return;
    if (immediate && this.pendingTimer !== null) {
      this.win.clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
    }

    // Taken before early returns: switching notes invalidates in-flight reads
    const run = ++this.scanRun;
    const file = this.resolveActiveFile(targetFile);
    if (!file || file.extension !== "md") {
      this.saveCurrentState();
      this.closeStudy();
      if (this.closed || run !== this.scanRun) return;
      this.collapsedLanes.clear();
      this.expandedRefs.clear();
      this.focused = null;
      this.targetScrollTop = 0;
      this.stateOwner = null;
      this.currentFile = null;
      this.currentReferences = [];
      this.currentLanes = [];
      this.lastScannedContent = null;
      this.lastScannedHeadings = null;
      this.drawnShape = null;
      this.drawnPath = null;
      this.renderInactiveState();
      return;
    }

    // Persist previous note's state and rehydrate new note's state if active note has switched
    // Compared against the state's owner, not currentFile: an overtaken scan may have
    // loaded another note's state while currentFile still names the one on screen.
    if (this.stateOwner !== file.path) {
      this.saveCurrentState();
      this.restoreSavedState(file.path);
    } else if (this.isVisible() && this.currentFile?.path === file.path) {
      this.targetScrollTop = this.contentEl.scrollTop ?? 0;
    }

    // The freshest text there is: an open editor's buffer before the file.
    const content = await readNoteText(this.app, file);

    // Stale guard: if another scan started or view closed while reading disk/buffer, discard this result.
    if (this.closed || run !== this.scanRun) {
      return;
    }

    /*
     * Both shortcuts below ask what is *drawn*, not what was scanned last. A
     * switch of notes fires two events at once (`active-leaf-change`,
     * `file-open`); the first scan notes the new file and then waits for the
     * study pane to close, the second one overtakes it. Asked against the last
     * scan, the second found „same note, same text“ and stopped, the first
     * stopped as overtaken — and the list kept showing the previous note.
     */
    const sameFile = this.drawnPath === file.path;
    /*
     * The headings come from Obsidian's metadata cache, which can be a step
     * behind the text: a note opened right after it was written was drawn
     * without its sections, and the cache's „changed“ that followed found the
     * same text and stopped — the sections never came (critique 5.9).
     */
    const headings = headingsKey(this.app, file);
    if (!force && sameFile && this.lastScannedContent === content && this.lastScannedHeadings === headings) {
      return;
    }

    this.currentFile = file;
    this.lastScannedContent = content;
    this.lastScannedHeadings = headings;

    // Scan entire note content without skipping frontmatter so direct study notes
    // (which store verse: [[...]] in YAML) are captured.
    const mentions = findMentions(content);
    const references = buildNoteReferences(mentions);
    this.currentReferences = references;

    const lanes: Lane[] = references.length > 0 ? lanesOf(this.app, file, mentions) : [];

    /*
     * Typing in the note changes its text on every keystroke, but rarely the
     * references in it. The whole list used to be rebuilt each time — every
     * expanded Bible excerpt re-read, every note card rendered again — which
     * flickered and cost the most on a tablet. Only a different set of lanes
     * and references is worth a new draw.
     */
    const shape = this.laneShape(lanes);
    if (!force && sameFile && shape === this.drawnShape) {
      this.currentLanes = lanes;
      return;
    }

    // Close the study pane before replacing the list.
    this.closeStudy();
    if (run !== this.scanRun) return;

    this.drawnShape = shape;
    this.drawnPath = file.path;
    this.currentLanes = lanes;

    if (lanes.length === 0) {
      this.renderEmptyState(file);
    } else {
      await this.renderLanes(file, lanes);
    }
  }

  /** What the drawn list depends on: lanes and their references, in order. */
  private drawnShape: string | null = null;
  /** The note the list on screen belongs to. */
  private drawnPath: string | null = null;

  private laneShape(lanes: Lane[]): string {
    return JSON.stringify(
      lanes.map((lane) => [lane.heading, lane.level, lane.refs.map((ref) => [this.refKey(ref), ref.occurrenceCount])]),
    );
  }

  /**
   * After a change in the vault index: the counts follow, and the study pane
   * catches up (it waits while its field is open).
   */
  async refreshExpanded(): Promise<void> {
    if (this.closed) return;
    for (const drawn of this.rows.values()) this.updateCount(drawn);
    await this.pane?.refresh();
  }

  // ------------------------------------------------------------------ counts

  /** The number beside a passage (see `refsCounts.ts`). */
  private updateCount(drawn: DrawnRow): void {
    this.counts.update(drawn.countEl, drawn.ref);
    if (drawn.countBtn) {
      const empty = drawn.countEl.hasClass("is-empty");
      drawn.countBtn.hidden = empty;
      const label = drawn.countEl.getAttribute("aria-label") ?? "";
      drawn.countBtn.setAttribute("aria-label", label ? `${label} — Studium öffnen` : "Studium öffnen");
      if (empty) drawn.countBtn.setAttribute("tabindex", "-1");
      else drawn.countBtn.removeAttribute("tabindex");
    }
  }

  // ------------------------------------------------------------------ states

  /**
   * The header of every state: the view's name over the name of the note it shows.
   *
   * The full path is the tooltip; the label is cut off by the stylesheet, since
   * the sidebar is narrow and a note's name is not.
   */
  private drawHeader(root: HTMLElement, title: string, path?: string): HTMLElement {
    return drawViewHeader(root, {
      icon: "book-marked",
      kicker: VIEW_NAMES.refs,
      title,
      tooltip: path,
      classes: {
        root: "bsc-refs-header",
        icon: "bsc-refs-icon",
        labels: "bsc-refs-labels",
        kicker: "bsc-refs-kicker",
        title: "bsc-refs-title",
      },
    }).header;
  }

  private renderInactiveState(): void {
    this.drawnShape = null;
    this.drawnPath = null;
    this.discardDrawn();
    const root = this.contentEl;
    root.style.minHeight = "";
    root.empty();
    root.addClass("bsc-refs-sidebar");

    this.drawHeader(root, "Keine aktive Notiz");

    const body = root.createDiv({ cls: "bsc-refs-body" });
    body.createDiv({
      cls: "bsc-refs-empty-state",
      text: "Öffne eine Notiz, um darin enthaltene Bibelstellen anzuzeigen.",
    });
  }

  private renderEmptyState(file: TFile): void {
    this.discardDrawn();
    const root = this.contentEl;
    root.style.minHeight = "";
    root.empty();
    root.addClass("bsc-refs-sidebar");

    this.drawHeader(root, file.basename, file.path);

    const body = root.createDiv({ cls: "bsc-refs-body" });
    body.createDiv({
      cls: "bsc-refs-empty-state",
      text: "Keine Bibelstellen in dieser Notiz gefunden. Schreib eine wie „Joh 3:16“ oder füge sie mit „Bibelstelle einfügen“ ein.",
    });
  }

  // ------------------------------------------------------------------ the list

  private async renderLanes(file: TFile, lanes: Lane[]): Promise<void> {
    this.discardDrawn();
    const generation = this.renderGeneration;
    const root = this.contentEl;
    root.style.minHeight = "";
    root.empty();
    root.addClass("bsc-refs-sidebar");

    // Prune state that points at lanes or references the note no longer has.
    const keys = laneKeys(lanes);
    this.laneKeyOf = new Map(lanes.map((lane, i) => [lane, keys[i]]));
    const validLaneKeys = new Set(lanes.map((l) => this.laneKey(l)));
    for (const lKey of Array.from(this.collapsedLanes)) {
      if (!validLaneKeys.has(lKey)) this.collapsedLanes.delete(lKey);
    }
    for (const [lKey, refSet] of Array.from(this.expandedRefs.entries())) {
      const lane = lanes.find((l) => this.laneKey(l) === lKey);
      if (!lane) {
        this.expandedRefs.delete(lKey);
        continue;
      }
      const validRefKeys = new Set(lane.refs.map((r) => this.refKey(r)));
      for (const rKey of Array.from(refSet)) if (!validRefKeys.has(rKey)) refSet.delete(rKey);
      if (refSet.size === 0) this.expandedRefs.delete(lKey);
    }
    if (this.focused && !this.isRefExpanded(this.focused.lane, this.focused.ref)) this.focused = null;

    const header = this.drawHeader(root, file.basename, file.path);

    const actions = header.createDiv({ cls: "bsc-refs-actions" });
    const expandAllBtn = actions.createEl("button", {
      cls: "bsc-refs-bulk-action",
      attr: { type: "button", "aria-label": "Bibeltexte anzeigen" },
    });
    this.expandAllBtn = expandAllBtn;
    setIcon(expandAllBtn, "chevrons-down");
    expandAllBtn.createSpan({ text: "Bibeltexte anzeigen" });
    expandAllBtn.onclick = (e: MouseEvent) => {
      e.stopPropagation();
      return this.expandAll();
    };

    const collapseAllBtn = actions.createEl("button", {
      cls: "bsc-card-act",
      attr: { type: "button", "aria-label": "Alles einklappen" },
    });
    setIcon(collapseAllBtn, "chevrons-up");
    collapseAllBtn.onclick = (e: MouseEvent) => {
      e.stopPropagation();
      return this.collapseAll();
    };

    const list = root.createDiv({ cls: "bsc-refs-list" });
    const pendingLoads: Promise<void>[] = [];
    /*
     * A note without H2/H3 headings has one lane, „(ohne Abschnitt)“. Showing it
     * as a lane only cost a click; its passages stand in the list directly.
     */
    const flat = lanes.length === 1 && lanes[0].heading === null;

    for (const [laneIndex, lane] of lanes.entries()) {
      const lKey = this.laneKey(lane);
      let laneBody = list;
      if (!flat) {
        const laneRow = list.createDiv({ cls: "bsc-lane-row" });
        laneRow.dataset.laneKey = lKey;
        if (lane.level === 3) laneRow.addClass("bsc-lane--h3");
        const laneBodyId = `bsc-refs-lane-${this.instanceId}-${generation}-${laneIndex}`;
        const laneHead = laneRow.createEl("button", {
          cls: "bsc-lane-header",
          attr: { type: "button", "aria-controls": laneBodyId },
        });
        laneHead.createSpan({ cls: "bsc-lane-chevron" });
        laneHead.createSpan({ cls: "bsc-lane-title", text: lane.heading ?? lane.title ?? "(ohne Abschnitt)" });
        laneHead.createSpan({ cls: "bsc-lane-count", text: String(lane.refs.length) });
        laneBody = laneRow.createDiv({ cls: "bsc-lane-body" });
        laneBody.id = laneBodyId;
        laneBody.dataset.laneKey = lKey;
        this.setLaneOpen(laneRow, !this.collapsedLanes.has(lKey));
        laneHead.onclick = () => {
          const open = this.collapsedLanes.has(lKey);
          if (open) this.collapsedLanes.delete(lKey);
          else this.collapsedLanes.add(lKey);
          this.setLaneOpen(laneRow, open);
          this.saveCurrentState();
        };
      }

      for (const [refIndex, ref] of lane.refs.entries()) {
        const drawn = this.drawRow(laneBody, lKey, ref, `${this.instanceId}-${generation}-${laneIndex}-${refIndex}`);
        if (this.isRefExpanded(lKey, drawn.refKey)) pendingLoads.push(this.openRow(drawn, { focus: false }));
      }
    }

    // The study pane returns to the passage that held it.
    const focus = this.focused;
    if (focus) {
      const drawn = this.rows.get(this.hostKey(focus.lane, focus.ref));
      if (drawn) {
        const priorLoads = [...pendingLoads];
        pendingLoads.push(
          Promise.allSettled(priorLoads).then(() => {
            if (generation !== this.renderGeneration) return;
            if (!this.rows.has(this.hostKey(drawn.laneKey, drawn.refKey))) return;
            if (!this.isRefExpanded(drawn.laneKey, drawn.refKey)) return;
            return this.focusRow(drawn, focus.chapter ?? drawn.ref.chapter, focus.verse);
          }),
        );
      }
    }

    // Rehydrate scroll position cleanly without layout shift
    const targetScroll = this.targetScrollTop;
    if (targetScroll > 0) {
      this.isRestoringScroll = true;
      try {
        root.scrollTop = targetScroll;
        if (pendingLoads.length > 0) {
          const neededHeight = targetScroll + (root.clientHeight || 0);
          if (root.scrollHeight < neededHeight) root.style.minHeight = `${neededHeight}px`;
          await Promise.allSettled(pendingLoads);
          if (generation === this.renderGeneration) {
            root.style.minHeight = "";
            root.scrollTop = targetScroll;
          }
        }
      } finally {
        if (generation === this.renderGeneration) {
          this.isRestoringScroll = false;
        }
      }
    } else {
      root.scrollTop = 0;
      if (pendingLoads.length > 0) await Promise.allSettled(pendingLoads);
    }
  }

  /** One passage of the note: a row that opens to its text and its study pane. */
  private drawRow(parent: HTMLElement, laneKey: string, ref: NoteReference, id: string): DrawnRow {
    const refKey = this.refKey(ref);
    const label = formatRef(ref);
    const row = parent.createDiv({ cls: "bsc-refs-row" });
    row.dataset.refKey = refKey;
    row.dataset.refLabel = label;
    row.dataset.laneKey = laneKey;

    const itemRow = row.createDiv({ cls: "bsc-refs-item-row" });
    const item = itemRow.createEl("button", {
      cls: "bsc-refs-item",
      attr: { type: "button", "aria-controls": `bsc-refs-details-${id}` },
    });
    item.createSpan({ cls: "bsc-refs-chevron" });
    item.createSpan({ cls: "bsc-refs-label", text: label });
    if (ref.occurrenceCount > 1) {
      // An image with a name, so the row's name says it in words (critique 5.9).
      item.createSpan({
        cls: "bsc-refs-count",
        text: `(×${ref.occurrenceCount})`,
        attr: { role: "img", "aria-label": `${ref.occurrenceCount}-mal in der Notiz` },
      });
    }
    const interactiveBadge = Boolean(this.indexer && this.media && this.settings);
    const countBtn = interactiveBadge
      ? itemRow.createEl("button", {
          cls: "bsc-refs-notes-badge-btn",
          attr: { type: "button" },
        })
      : null;
    const countEl = (countBtn ?? itemRow).createSpan({ cls: "bsc-refs-notes-badge is-empty" });

    const details = row.createDiv({ cls: "bsc-refs-details", attr: { id: `bsc-refs-details-${id}` } });
    const passageHost = details.createDiv({ cls: "bsc-refs-scripture-host" });
    const studyHost = details.createDiv({ cls: "bsc-refs-study-host" });

    const drawn: DrawnRow = {
      laneKey,
      refKey,
      ref,
      row,
      item,
      countEl,
      countBtn,
      passageHost,
      studyHost,
      passageRun: 0,
      verses: new Map(),
    };
    this.rows.set(this.hostKey(laneKey, refKey), drawn);
    this.setRowOpen(drawn, this.isRefExpanded(laneKey, refKey));
    this.updateCount(drawn);

    if (countBtn) {
      const openStudyDirectly = (e: MouseEvent) => {
        e.stopPropagation();
        if (!this.isRefExpanded(laneKey, refKey)) {
          void this.openRow(drawn, { focus: true });
        } else if (this.paneRow === drawn) {
          this.closeStudy();
          this.focused = null;
          this.markActiveVerse(drawn, ref.chapter, null);
          this.saveCurrentState();
        } else {
          void this.focusRow(drawn, ref.chapter, ref.startVerse);
        }
      };
      countBtn.onclick = openStudyDirectly;
    }

    // The promise is handed back so whoever clicks can wait for the passage.
    item.onclick = () =>
      this.isRefExpanded(laneKey, refKey) ? this.closeRow(drawn) : this.openRow(drawn, { focus: true });
    return drawn;
  }

  /**
   * Opens or closes a lane row: the class hides the lane's body (the stylesheet
   * has the rule) and the chevron follows.
   */
  private setLaneOpen(laneRow: HTMLElement, open: boolean): void {
    laneRow.toggleClass("is-collapsed", !open);
    const chevron = laneRow.querySelector<HTMLElement>(".bsc-lane-chevron");
    if (chevron) setIcon(chevron, open ? "chevron-down" : "chevron-right");
    laneRow.querySelector(".bsc-lane-header")?.setAttribute("aria-expanded", String(open));
  }

  private setRowOpen(drawn: DrawnRow, open: boolean): void {
    drawn.row.toggleClass("is-expanded", open);
    const chevron = drawn.row.querySelector<HTMLElement>(".bsc-refs-chevron");
    if (chevron) setIcon(chevron, open ? "chevron-down" : "chevron-right");
    // The name comes from the row's content — the passage, how often it stands
    // in the note, what there is about it; aria-expanded says open or shut. A
    // label „… einklappen“ hid the counts from a screen reader (critique 5.9).
    drawn.item.setAttribute("aria-expanded", String(open));
  }

  /** Opens a passage: its text, and — when asked — the study pane below it. */
  private async openRow(drawn: DrawnRow, options: { focus: boolean }): Promise<void> {
    const generation = this.renderGeneration;
    this.setRefExpanded(drawn.laneKey, drawn.refKey, true);
    this.setRowOpen(drawn, true);
    this.saveCurrentState();
    const loading = this.loadPassage(drawn);
    const run = drawn.passageRun;
    await loading;
    if (
      generation !== this.renderGeneration ||
      run !== drawn.passageRun ||
      !this.rows.has(this.hostKey(drawn.laneKey, drawn.refKey))
    ) {
      return;
    }
    if (!this.isRefExpanded(drawn.laneKey, drawn.refKey)) return;
    if (options.focus) await this.focusRow(drawn, drawn.ref.chapter, drawn.ref.startVerse);
  }

  private closeRow(drawn: DrawnRow): void {
    if (this.paneRow === drawn) {
      this.closeStudy();
      this.focused = null;
    }
    this.setRefExpanded(drawn.laneKey, drawn.refKey, false);
    drawn.passageRun++;
    drawn.passageHost.empty();
    this.setRowOpen(drawn, false);
    this.saveCurrentState();
  }

  /** „Bibeltexte anzeigen“: every passage's text, without moving the study pane. */
  private async expandAll(): Promise<void> {
    if (!this.currentFile || this.currentLanes.length === 0 || this.isExpandingAll) return;
    const generation = this.renderGeneration;
    this.isExpandingAll = true;
    if (this.expandAllBtn) this.expandAllBtn.disabled = true;
    try {
      this.collapsedLanes.clear();
      for (const laneRow of Array.from(this.contentEl.querySelectorAll<HTMLElement>(".bsc-lane-row"))) {
        this.setLaneOpen(laneRow, true);
      }
      const loads: Promise<void>[] = [];
      for (const drawn of this.rows.values()) {
        if (!this.isRefExpanded(drawn.laneKey, drawn.refKey)) loads.push(this.openRow(drawn, { focus: false }));
      }
      this.saveCurrentState();
      await Promise.allSettled(loads);
    } finally {
      if (generation === this.renderGeneration) {
        this.isExpandingAll = false;
        if (this.expandAllBtn) this.expandAllBtn.disabled = false;
      }
    }
  }

  private collapseAll(): void {
    if (!this.currentFile || this.currentLanes.length === 0 || this.isCollapsingAll) return;
    this.isCollapsingAll = true;
    try {
      this.isExpandingAll = false;
      if (this.expandAllBtn) this.expandAllBtn.disabled = false;
      this.closeStudy();
      this.focused = null;
      for (const drawn of this.rows.values()) {
        this.setRefExpanded(drawn.laneKey, drawn.refKey, false);
        drawn.passageRun++;
        drawn.passageHost.empty();
        this.setRowOpen(drawn, false);
      }
      for (const lane of this.currentLanes) this.collapsedLanes.add(this.laneKey(lane));
      for (const laneRow of Array.from(this.contentEl.querySelectorAll<HTMLElement>(".bsc-lane-row"))) {
        this.setLaneOpen(laneRow, false);
      }
      this.saveCurrentState();
    } finally {
      this.isCollapsingAll = false;
    }
  }

  // ------------------------------------------------------------------ the text

  /**
   * The passage's text, drawn by the reader's own builder (views/passage.ts),
   * stanza headings included. A verse number opens the
   * verse menu, the verse itself becomes the study pane's verse.
   */
  private async loadPassage(drawn: DrawnRow): Promise<void> {
    const generation = this.renderGeneration;
    const run = ++drawn.passageRun;
    const { ref } = drawn;
    const bibleFolder = this.settings?.()?.bibleFolder ?? DEFAULT_BIBLE_FOLDER;
    const pieces = await readPassage(this.app, ref, {
      bibleFolder,
      lastVerseOf: this.lastVerseOf,
      superseded: () => generation !== this.renderGeneration || run !== drawn.passageRun,
    });
    if (pieces === null || generation !== this.renderGeneration || run !== drawn.passageRun) return;
    drawn.passageHost.empty();
    drawn.verses = new Map(pieces.flatMap((p) => p.verses.map((v): [string, PassageVerse] => [`${p.chapter}:${v.number}`, v])));
    drawRefsPassage(drawn.passageHost, ref, pieces, {
      openInBible: () => {
        if (this.onOpenRef) {
          void this.onOpenRef(ref);
        } else {
          const chapterFile = findChapterFile(this.app, ref.book, ref.chapter, bibleFolder);
          if (chapterFile) void openNote(this.app, chapterFile);
        }
      },
      isActive: (chapter, verse) => {
        const focused = this.focused;
        return this.paneRow === drawn && focused?.verse === verse && (focused.chapter ?? ref.chapter) === chapter;
      },
      isStudyOpen: () => this.paneRow === drawn,
      toggleStudy: () => {
        if (this.paneRow === drawn) {
          this.closeStudy();
          this.focused = null;
          this.markActiveVerse(drawn, ref.chapter, null);
          this.saveCurrentState();
        } else {
          void this.focusRow(drawn, ref.chapter, ref.startVerse);
        }
      },
      verseMenu: (chapter, verse, anchor) => this.showVerseMenu(drawn, chapter, verse, anchor),
      selectVerse: (chapter, verse) => void this.focusRow(drawn, chapter, verse),
      hasSelection: () => {
        const selection = this.contentEl.ownerDocument?.getSelection?.();
        return !!selection && !selection.isCollapsed && !!selection.toString().trim();
      },
    });
  }

  private markActiveVerse(drawn: DrawnRow, chapter: number, verse: number | null): void {
    for (const el of Array.from(this.contentEl.querySelectorAll<HTMLElement>(".bsc-refs-row .bsc-verse.is-active"))) {
      el.removeClass("is-active");
    }
    if (verse === null) return;
    for (const el of Array.from(drawn.passageHost.querySelectorAll<HTMLElement>(".bsc-verse"))) {
      if (el.dataset.verse === String(verse) && el.dataset.chapter === String(chapter)) el.addClass("is-active");
    }
  }

  // ------------------------------------------------------------------ the study pane

  /**
   * Puts the study pane under a passage, on one of its verses — moving it from
   * the passage that held it.
   */
  private async focusRow(drawn: DrawnRow, chapter: number, verse: number): Promise<void> {
    if (!this.indexer || !this.media || !this.settings) return;
    const generation = this.renderGeneration;
    const passageRun = drawn.passageRun;
    const hostKey = this.hostKey(drawn.laneKey, drawn.refKey);
    if (!this.rows.has(hostKey)) return;
    if (this.paneRow !== drawn) {
      this.closeStudy();
      if (generation !== this.renderGeneration || passageRun !== drawn.passageRun || !this.rows.has(hostKey)) return;
      const pane = new StudyPane(
        this.app,
        drawn.studyHost,
        this.settings,
        this.indexer,
        (v) => drawn.verses.get(`${this.focused?.chapter ?? drawn.ref.chapter}:${v}`)?.plainText ?? null,
        this.media,
        this.excludeFolder ?? (async () => {}),
        {
          excludeSource: () => this.currentFile?.path ?? null,
          persistSettings: this.persistSettings,
          ignoreArchiveFolder: this.ignoreArchiveFolder,
        },
      );
      this.addChild(pane);
      this.pane = pane;
      this.paneRow = drawn;
      drawn.row.addClass("has-study");
    }
    const fRun = ++this.focusRun;
    this.focused = { lane: drawn.laneKey, ref: drawn.refKey, verse, chapter };
    const pane = this.pane;
    await pane?.setVerse(drawn.ref.book, chapter, verse);
    if (
      generation !== this.renderGeneration ||
      fRun !== this.focusRun ||
      passageRun !== drawn.passageRun ||
      this.pane !== pane ||
      this.paneRow !== drawn
    ) {
      return;
    }
    this.markActiveVerse(drawn, chapter, verse);
    this.updateStudyButtons();
    this.saveCurrentState();
  }

  /** Removes the study pane from the row that holds it. */
  private closeStudy(): void {
    this.focusRun++;
    const pane = this.pane;
    const row = this.paneRow;
    if (!pane) return;
    this.pane = null;
    this.paneRow = null;
    this.removeChild(pane);
    pane.detach();
    row?.row.removeClass("has-study");
    if (row) this.markActiveVerse(row, 0, null);
    this.updateStudyButtons();
  }

  private updateStudyButtons(): void {
    for (const drawn of this.rows.values()) {
      const btn = drawn.passageHost.querySelector<HTMLButtonElement>(".bsc-refs-scripture-study-btn");
      if (!btn) continue;
      const isOpen = this.paneRow === drawn;
      btn.toggleClass("is-active", isOpen);
      btn.setAttribute("aria-label", isOpen ? "Persönliches Studium ausblenden" : "Persönliches Studium anzeigen");
      btn.setAttribute("aria-expanded", String(isOpen));
      const label = btn.querySelector("span:not(.bsc-refs-scripture-icon)");
      if (label) label.textContent = isOpen ? "Studium schließen" : "Studium öffnen";
    }
  }

  // ------------------------------------------------------------------ menus

  /** What the menus may ask of the sidebar, for one passage (see `refsMenus.ts`). */
  private menuHost(drawn: DrawnRow): RefsMenuHost {
    return {
      win: () => this.contentEl.ownerDocument?.defaultView ?? window,
      showMenu: (entries, anchor, below) =>
        showPopover(entries, anchor, this.contentEl.ownerDocument, { below, app: this.app }),
      focusVerse: (chapter, verse) => this.focusRow(drawn, chapter, verse),
      pickMedium: () => this.pane?.pickMedium(),
      copyToClipboard: (text, message) => void this.copyToClipboard(text, message),
    };
  }

  /** The reader's verse menu, for a verse of a passage here. */
  private showVerseMenu(drawn: DrawnRow, chapter: number, verse: number, anchor: DOMRect): void {
    showRefsVerseMenu(
      this.menuHost(drawn),
      { book: drawn.ref.book, chapter, startVerse: verse, endVerse: verse },
      drawn.verses.get(`${chapter}:${verse}`)?.plainText,
      anchor,
    );
  }

  private scheduleSelectionCheck(delay: number): void {
    if (this.selectionTimer !== null) this.win.clearTimeout(this.selectionTimer);
    this.selectionTimer = this.win.setTimeout(() => {
      this.selectionTimer = null;
      this.checkSelection();
    }, delay);
  }

  /** A selection in a passage — one verse or several of a chapter — opens the reader's selection menu, once per selection. */
  private checkSelection(): void {
    this.selectionMenu.check(this.contentEl.ownerDocument?.getSelection?.(), (selection) => {
      const found = selectedVerses(selection, this.contentEl);
      const drawn = found ? this.rows.get(this.hostKey(found.row.dataset.laneKey ?? "", found.row.dataset.refKey ?? "")) : undefined;
      return found && drawn ? { found, book: drawn.ref.book, rowKey: drawn.refKey, host: this.menuHost(drawn) } : null;
    });
  }

  private copyToClipboard(text: string, message: string): Promise<void> {
    return copyWithNotice(text, message);
  }
}

/**
 * A key per lane for the remembered open/closed state: the heading text, and
 * for a heading that repeats („## Notizen“ twice) its count — two sections of
 * one name shared their state and their rows.
 */
export function laneKeys(lanes: readonly Lane[]): string[] {
  const seen = new Map<string, number>();
  return lanes.map((lane) => {
    const base = lane.heading ?? "__no_section__";
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base}#${n}`;
  });
}
