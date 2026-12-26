import { ItemView, Menu, Notice, Platform, Scope, TFile, WorkspaceLeaf, setIcon, type ViewStateResult } from "obsidian";
import { isImeComposing } from "../ui/dialog";
import { dispatchReaderKey, registerReaderShortcuts, type ReaderKeyHost } from "./readerKeys";
import { drawNoteMarkers, groupByLine, type MarkedVerse } from "./readerNoteMarkers";
import { drawMissingChapter } from "./readerMissing";
import { drawReaderNav, type RecentPlace } from "./readerNav";
import { copyWithNotice } from "../ui/clipboard";
import { SelectionMenu, showVerseMenu, type ReaderMenuHost } from "./readerMenus";
import type { BibleBook, ScriptureRef } from "../core/types";
import type { BibleStudySettings } from "../core/settings";
import { BIBLE_BOOKS, bookByNumber } from "../data/bibleBooks";
import { formatRef } from "../core/referenceParser";
import { VerseHover } from "../core/verseHover";
import { nextChapter, previousChapter } from "../core/navigation";
import {
  buildChapterViewModel,
  chapterTitle,
  type ChapterViewModel,
  type VerseVM,
} from "../core/chapterViewModel";
import { chapterPath, normalizePath } from "../core/pathResolver";
import { chapterLastVerse, readChapter } from "../obsidian/vaultAccess";
import { spansChapters } from "../core/refRange";
import type { VaultVerseIndexer } from "../indexers/VaultVerseIndexer";
import type { MediaIndexManager } from "../indexers/MediaIndexManager";
import { SplitHandle } from "./splitHandle";
import type { ViewServices } from "./services";
import { listenForSwipe } from "./swipeGesture";
import { BookPickerModal } from "../modals/BookPickerModal";
import { TAB_LABELS, VIEW_NAMES, studyTabLabel } from "../core/uiNames";
import { StudyPane } from "./StudyPane";
import { MediaPickerModal } from "../modals/MediaPickerModal";
import { showPopover, hidePopover, isPopoverOpen } from "../ui/Popover";
import { failureNotice } from "../ui/failureNotice";
import { quoteWithSource, type PopoverEntry } from "../core/menus";
import { ShortcutsModal } from "../modals/ShortcutsModal";
import { STUDY_WIDTH_MAX, STUDY_WIDTH_MIN } from "../core/studyWidth";
import { drawPassage } from "./passage";

export const BIBLE_VIEW_TYPE = "bible-reader-view";

/** Below this width the two columns become a pair of tabs. */
const NARROW_BELOW = 650;
/** Numbers each reader, so two of them (a split, a popped-out window) never share the tabs' ids. */
let readerSerial = 0;
/** Below this width the omnibox collapses into a compact search icon button. */
const COMPACT_HEADER_BELOW = 780;

interface ReaderState {
  bookNumber: number;
  chapter: number;
  verse: number | null;
  endVerse?: number | null;
}

/** A place the reader has been — what „Zurück“ returns to. */
interface ReaderPlace {
  book: BibleBook;
  chapter: number;
  verse: number | null;
  endVerse: number | null;
  scrollTop: number;
  /** What the history list calls it: „Psalm 23:4“. */
  label: string;
}

/** How far back „Zurück“ reaches. */
const HISTORY_LIMIT = 50;
/** How many places the history list on the back arrow shows. */
const HISTORY_MENU_SIZE = 15;

/** „Psalm 23“, „Psalm 23:4“ or „Psalm 23:4-6“ — what the history list shows. */
function placeLabel(book: BibleBook, chapter: number, verse: number | null, endVerse: number | null): string {
  if (verse === null) return chapterTitle(book, chapter);
  return formatRef({ book, chapter, startVerse: verse, endVerse: endVerse ?? verse });
}

/**
 * The Bible view.
 *
 * Text on the left, „Persönliches Studium“ on the right. When the column gets
 * too narrow they become two tabs — reading Bible text in a 300-pixel column
 * would be worse than a switch.
 */
export class BibleReaderView extends ItemView {
  private book: BibleBook = BIBLE_BOOKS[0];
  private chapter = 1;
  private activeVerse: number | null = null;
  private activeVerseRange: { start: number; end: number } | null = null;
  /** Where the reader has been; „Zurück“ returns there. */
  private history: ReaderPlace[] = [];

  /*
   * Obsidian restores a reader it loads late — a tab behind „Bibelstellen in
   * Notiz“ after a restart — by calling `setState` with the saved place, and it
   * did so right *after* the jump that loaded it: „Öffnen“ in a card showed the
   * reader at its old chapter. A jump before that first restore wins.
   */
  private restored = false;
  private jumpedBeforeRestore = false;
  private backBtn!: HTMLElement;

  private titleTextEl!: HTMLElement;
  private previousBtn: HTMLButtonElement | null = null;
  private nextBtn: HTMLButtonElement | null = null;
  /** What the header's title says, in full and in the short form for a narrow header. */
  private titleForms: { full: string; short: string } | null = null;
  private omniEl!: HTMLInputElement;
  private bodyEl!: HTMLElement;
  /** Scroll offset of each pane when it was last hidden in the narrow layout. */
  private paneScroll: Partial<Record<"bible" | "study", { top: number; last: Element | null }>> = {};
  private splitEl!: HTMLElement;
  /** The draggable edge between the text and the study pane. */
  private handleEl!: HTMLElement;
  private studyTabEl!: HTMLElement;
  private bibleTabEl!: HTMLElement;
  private readonly idSuffix = String(++readerSerial);
  /**
   * The embedded study pane — `null` while it sits in a leaf of its own.
   *
   * Not merely hidden but genuinely absent: the pane holds the note editor,
   * and two editors over the same note would each write on the other's
   * baseline.
   */
  private study: StudyPane | null = null;

  /** The displayed chapter's model — the basis for notes and menus. */
  private model: ChapterViewModel | null = null;
  /** The current chapter's flowing-text container — the note markers' measuring anchor. */
  private chapterEl: HTMLElement | null = null;
  /** Holds the note-count markers, positioned in the chapter's left margin. */
  private noteGutterEl: HTMLElement | null = null;
  /** Each drawn verse's number button, by verse — `layoutNoteMarkers`' measuring targets. */
  private verseNumEls = new Map<number, HTMLElement>();
  /** Elements making up each verse, for O(1) hover, selection and scroll without full-DOM querying. */
  private verseEls = new Map<number, HTMLElement>();
  /** Handle for debouncing/throttling marker layout to the next animation frame. */
  private markerLayoutRaf: number | null = null;
  /** Handle for pending scrollToVerse animation frame. */
  private scrollRaf: number | null = null;
  /** Pending mouseup selection check timer. */
  private mouseupTimer: number | null = null;
  /** Cleanup for timers/listeners created by `drawReaderNav`. */
  private navCleanup: (() => void) | null = null;
  /** Cleanup for window/document-scoped listeners (rebound if view migrates to/from a popout window). */
  private windowScopeCleanup: (() => void) | null = null;
  /** Unregisters `onWindowMigrated` when the view closes. */
  private unsubWindowMigrated: (() => void) | null = null;
  /** Re-measures gutter markers when the chapter reflows without a view resize. */
  private markerLayoutObserver: ResizeObserver | null = null;
  /** Which verse the pointer lights; see `drawVerse`. */
  private readonly hover = new VerseHover({
    set: (verse, on) => this.setVerseHover(verse, on),
    schedule: (fn, ms) => this.win.setTimeout(fn, ms),
    cancel: (handle) => this.win.clearTimeout(handle as number),
  });
  private narrow = false;
  private compactHeader = false;
  /**
   * Running number of the draw.
   *
   * `drawChapter` reads the chapter file with `await`. Two jumps in quick
   * succession — twice on ›, or the omnibox while the previous chapter is
   * still loading — can come back in reverse order. Without this counter the
   * older result then drew over the newer one: the screen showed one chapter's
   * header and another one's text.
   */
  private drawRun = 0;
  /** Unregisters the index listener on close. */
  private unsubscribe: (() => void) | null = null;
  /** The debounced look at the text selection. */
  private menuOpenAtPress = false;
  /** When the last touch began: the mouse events a tap emulates afterwards are not a new press. */
  private lastTouchAt = 0;
  private selectionPending: number | null = null;
  /** The menu over a text selection, offered once per selection. */
  private readonly selectionMenu = new SelectionMenu();
  /** Active pulse timer to synchronize and clean up verse animation. */
  private pulseTimer: number | null = null;

  private settings: () => BibleStudySettings;
  private indexer: VaultVerseIndexer;
  private media: MediaIndexManager;
  /** Excludes a folder from the mention search — passed on to StudyPane. */
  private excludeFolder: (folder: string) => Promise<void>;
  private ignoreArchiveFolder?: (folder: string) => Promise<void>;
  /** Writes the settings — the dragged width of the study pane lives there. */
  private persistSettings: () => Promise<void>;

  constructor(leaf: WorkspaceLeaf, services: ViewServices) {
    super(leaf);
    this.scope = new Scope(this.app.scope);
    this.settings = services.settings;
    this.indexer = services.indexer;
    this.media = services.media;
    this.excludeFolder = services.excludeFolder;
    this.ignoreArchiveFolder = services.ignoreArchiveFolder;
    this.persistSettings = services.persistSettings ?? (async () => {});
  }

  override getViewType(): string {
    return BIBLE_VIEW_TYPE;
  }

  override getDisplayText(): string {
    return VIEW_NAMES.reader;
  }

  override getIcon(): string {
    return "book-open";
  }

  override getState(): Record<string, unknown> {
    const state: ReaderState = {
      bookNumber: this.book.number,
      chapter: this.chapter,
      verse: this.activeVerse,
      endVerse: this.activeVerseRange?.end ?? null,
    };
    return { ...state };
  }

  override async setState(state: unknown, result: ViewStateResult): Promise<void> {
    const restoring = !this.restored;
    this.restored = true;
    if (restoring && this.jumpedBeforeRestore) {
      await super.setState(state, result);
      return;
    }
    const s = state as Partial<ReaderState> | null;
    const book = bookByNumber(s?.bookNumber ?? 1);
    if (book) {
      this.book = book;
      const chapter = s?.chapter ?? 1;
      this.chapter = chapter >= 1 && chapter <= book.chapters ? chapter : 1;
      this.activeVerse = s?.verse ?? null;
      const endVerse = s?.endVerse ?? null;
      if (this.activeVerse !== null && endVerse !== null && endVerse > this.activeVerse) {
        this.activeVerseRange = { start: this.activeVerse, end: endVerse };
      } else {
        this.activeVerseRange = null;
      }
    }
    await super.setState(state, result);
    await this.drawChapter();
  }

  override async onOpen(): Promise<void> {
    const root = this.contentEl;
    root.empty();
    root.addClass("bsc-reader");

    this.buildNav(root.createDiv({ cls: "bsc-nav" }));
    this.buildTabs(root.createDiv({ cls: "bsc-tabs" }));

    this.splitEl = root.createDiv({ cls: "bsc-split" });
    this.splitEl.dataset.pane = "bible";
    this.bodyEl = this.splitEl.createDiv({ cls: "bsc-body" });
    // Before the pane, so it sits between the two. A pane embedded again after
    // being detached is appended and lands behind it just the same.
    this.handleEl = this.splitEl.createDiv({
      cls: "bsc-split-handle",
      attr: {
        role: "separator",
        tabindex: "0",
        "aria-orientation": "vertical",
        "aria-label": `Breite von „${VIEW_NAMES.study}“`,
        "aria-valuemin": String(STUDY_WIDTH_MIN),
        "aria-valuemax": String(STUDY_WIDTH_MAX),
      },
    });
    this.bindWindowListeners();
    const migratable = this.contentEl as HTMLElement & { onWindowMigrated?: (cb: (win: Window) => void) => () => void };
    if (typeof migratable.onWindowMigrated === "function") {
      this.unsubWindowMigrated = migratable.onWindowMigrated(() => {
        this.bindWindowListeners();
        if (this.chapterEl) this.observeChapterLayout(this.chapterEl);
      });
    }

    this.buildStudyPane();
    this.setPane("bible");

    if (this.scope && typeof this.scope.register === "function") {
      this.registerReaderShortcuts(this.scope);
    }

    // Power-user shortcuts (j/k, arrows, /, Mod+K) when focus is in the view.
    this.registerDomEvent(this.contentEl, "keydown", (event: KeyboardEvent) => {
      this.handleKeyDown(event);
    });

    // Menu 2 hangs off mouse release: only then is the selection settled.
    this.registerDomEvent(this.bodyEl, "mouseup", () => {
      if (this.mouseupTimer !== null) this.win.clearTimeout(this.mouseupTimer);
      this.mouseupTimer = this.win.setTimeout(() => {
        this.mouseupTimer = null;
        this.checkSelection();
      }, 0);
    });

    listenForSwipe({
      el: this.bodyEl,
      listen: (target, type, callback, options) =>
        this.registerDomEvent(
          target as HTMLElement,
          type as "click",
          callback as unknown as (event: MouseEvent) => void,
          options,
        ),
      windowWidth: () => this.win.innerWidth,
      blocked: () => {
        const selection = this.win.getSelection();
        return (!!selection && !selection.isCollapsed && !!selection.toString().trim()) || isPopoverOpen();
      },
      onSwipe: (direction) => {
        const target =
          direction === "forward"
            ? nextChapter(this.book, this.chapter)
            : previousChapter(this.book, this.chapter);
        // At the start of 1. Mose and the end of Offenbarung it stops.
        if (target) void this.gotoPosition(target.book, target.chapter, null, null, { record: false });
      },
    });

    // When the index changes in the background, markers and cards follow.
    this.unsubscribe = this.indexer.onUpdate(() => {
      this.layoutNoteMarkers();
      void this.study?.refresh();
    });

    /*
     * When the displayed chapter file changes, it is redrawn.
     *
     * The indexer is no use for this: it explicitly skips the Bible folder.
     * Without this listener a second Bible view — or one beside an open editor
     * window, or behind a running sync — showed stale text indefinitely.
     */
    const redrawIfShown = (file: unknown, oldPath?: string) => {
      if (!(file instanceof TFile)) return;
      const matchesNew = this.isDisplayedChapterFile(file.path);
      const matchesOld = oldPath !== undefined && this.isDisplayedChapterFile(oldPath);
      if (!matchesNew && !matchesOld) return;
      // The open menu belongs to text that no longer exists in that form.
      hidePopover();
      void this.drawChapter({ keepPosition: true });
    };
    this.registerEvent(this.app.vault.on("modify", redrawIfShown));
    // A chapter that was missing arrives later — a sync still bringing files to
    // a new device, a file put back. The reader showed „nicht gefunden“ until
    // the next page turn.
    this.registerEvent(this.app.vault.on("create", redrawIfShown));
    this.registerEvent(this.app.vault.on("delete", redrawIfShown));
    this.registerEvent(this.app.vault.on("rename", redrawIfShown));

    // Obsidian only calls onResize on a real size change. The default opening
    // location is the right sidebar — the view is narrow there from the start,
    // and without this nudge it would stay in the two-column layout until the
    // first drag on the edge.
    this.onResize();

    await this.drawChapter();
  }

  override async onClose(): Promise<void> {
    // A chapter still being read must not draw or announce a position after this.
    this.drawRun++;
    this.markerLayoutObserver?.disconnect();
    this.markerLayoutObserver = null;
    if (this.markerLayoutRaf !== null) {
      if (typeof this.win.cancelAnimationFrame === "function") {
        this.win.cancelAnimationFrame(this.markerLayoutRaf);
      }
      this.markerLayoutRaf = null;
    }
    if (this.scrollRaf !== null) {
      if (typeof this.win.cancelAnimationFrame === "function") {
        this.win.cancelAnimationFrame(this.scrollRaf);
      }
      this.scrollRaf = null;
    }
    if (this.mouseupTimer !== null) {
      this.win.clearTimeout(this.mouseupTimer);
      this.mouseupTimer = null;
    }
    if (this.selectionPending !== null) this.win.clearTimeout(this.selectionPending);
    this.selectionPending = null;
    if (this.pulseTimer !== null) this.win.clearTimeout(this.pulseTimer);
    this.pulseTimer = null;
    this.navCleanup?.();
    this.navCleanup = null;
    this.unsubWindowMigrated?.();
    this.unsubWindowMigrated = null;
    this.windowScopeCleanup?.();
    this.windowScopeCleanup = null;
    if (this.study) {
      this.removeChild(this.study);
      this.study = null;
    }
    this.paneScroll = {};
    this.model = null;
    this.chapterEl = null;
    this.noteGutterEl = null;
    this.verseEls.clear();
    this.verseNumEls.clear();
    this.hover.dispose();
    hidePopover();
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.contentEl.empty();
  }

  /**
   * The window this view sits in.
   *
   * Not necessarily the main window: Obsidian can be popped out into its own.
   * Selection, timers and animation frames then belong there — otherwise the
   * main window's `window.getSelection()` returns nothing, and selecting text
   * in the popped-out window opened no menu.
   */
  private get win(): Window {
    return this.contentEl.ownerDocument.defaultView ?? window;
  }

  /**
   * Binds document/window-scoped listeners (SplitHandle, visualViewport,
   * selectionchange, mousedown/touchstart) to the view's current window.
   * Re-runs cleanly when Obsidian migrates the leaf into or out of a popout.
   */
  private bindWindowListeners(): void {
    this.windowScopeCleanup?.();
    const doc = this.contentEl.ownerDocument;
    const win = this.win;
    const tearDown: (() => void)[] = [];
    const listen = <E extends Event = Event>(
      target: EventTarget,
      type: string,
      callback: (event: E) => void,
      options?: boolean | AddEventListenerOptions,
    ): void => {
      const fn = callback as EventListener;
      if (typeof target.addEventListener === "function") {
        target.addEventListener(type, fn, options);
        tearDown.push(() => target.removeEventListener?.(type, fn, options));
      }
      // Also mirror onto `registerDomEvent` on initial bind so test harnesses
      // inspecting `domEreignisse` continue to see the registered listeners.
      if (!this.windowScopeCleanup) {
        this.registerDomEvent(
          target as HTMLElement,
          type as "click",
          callback as unknown as (event: MouseEvent) => void,
          options,
        );
      }
    };

    new SplitHandle({
      handleEl: this.handleEl,
      splitEl: this.splitEl,
      doc,
      listen,
      initialWidth: this.settings().studyPaneWidth,
      save: (width) => this.keepStudyWidth(width),
    });

    const vv = win.visualViewport;
    if (vv && typeof vv.addEventListener === "function") {
      const updateVvh = () => {
        this.contentEl.style.setProperty("--bsc-vvh", `${vv.height}px`);
      };
      updateVvh();
      vv.addEventListener("resize", updateVvh);
      tearDown.push(() => {
        vv.removeEventListener("resize", updateVvh);
        this.contentEl.style.removeProperty?.("--bsc-vvh");
      });
    }

    const noteMenuOpen = () => {
      this.menuOpenAtPress = doc.querySelector(".bsc-popover") !== null;
    };
    listen(
      doc,
      "mousedown",
      () => {
        if (Date.now() - this.lastTouchAt < 1000) return;
        noteMenuOpen();
      },
      true,
    );
    listen(
      doc,
      "touchstart",
      () => {
        this.lastTouchAt = Date.now();
        noteMenuOpen();
      },
      { capture: true, passive: true },
    );
    listen(doc, "selectionchange", () => {
      if (this.selectionPending !== null) win.clearTimeout(this.selectionPending);
      this.selectionPending = win.setTimeout(() => {
        this.selectionPending = null;
        this.checkSelection();
      }, 300);
    });

    this.windowScopeCleanup = () => {
      for (const fn of tearDown) fn();
    };
  }

  /** Obsidian's own hook — more reliable than a ResizeObserver. */
  override onResize(): void {
    const width = this.contentEl.clientWidth;
    const narrow = width < NARROW_BELOW;
    const compactHeader = width < COMPACT_HEADER_BELOW;
    if (narrow !== this.narrow) {
      this.narrow = narrow;
      this.contentEl.toggleClass("is-narrow", narrow);
      if (!narrow) this.setPane("bible");
      else this.linkTabPanels();
    }
    if (compactHeader !== this.compactHeader) {
      this.compactHeader = compactHeader;
      this.contentEl.toggleClass("is-compact-header", compactHeader);
    }
    this.fitNavTitle();
    if (this.omniEl) {
      this.omniEl.placeholder = narrow
        ? "Bibelstelle … z. B. 1Mo 49:14"
        : "Bibelstelle … z. B. 1Mo 49:14 · Joh 3 · Judas";
    }
    // Text reflows at every width, not only across the narrow breakpoint —
    // the note markers' vertical offsets need the same re-measurement.
    this.layoutNoteMarkers();
  }

  /** Saves a width the handle hands over, if it differs from the stored one. */
  private async keepStudyWidth(width: number): Promise<void> {
    const settings = this.settings();
    if (settings.studyPaneWidth === width) return;
    settings.studyPaneWidth = width;
    await this.saveSettingsSafely();
  }

  private async saveSettingsSafely(): Promise<void> {
    try {
      await this.persistSettings();
    } catch (error) {
      console.warn("[Bible Study Companion] Settings could not be saved:", error);
      failureNotice("Die Einstellungen konnten nicht gespeichert werden.", error, "Versuche es erneut.");
    }
  }

  // ---------------------------------------------------------------- Navigation

  /** The header: back, chapter arrows, title, omnibox, shortcuts (see `readerNav.ts`). */
  private buildNav(bar: HTMLElement): void {
    const nav = drawReaderNav(bar, {
      win: () => this.win,
      goBack: () => void this.goBack(),
      showHistory: (event) => this.showHistory(event),
      showHistoryBelow: (anchor) => this.showHistory(anchor),
      stepChapter: (direction) => this.stepChapter(direction),
      openBookPicker: () => this.openBookPicker(),
      openShortcuts: () => this.openShortcutsModal(),
      currentBook: () => this.book,
      // After a jump the keys go on in the text, at the verse jumped to (the box
      // they were typed in closes). On a touch screen the keyboard just goes.
      gotoRef: (ref) => void this.gotoRef(ref).then(() => {
        if (!Platform.isMobile) this.focusText();
      }),
      closeOmnibox: () => this.closeOmnibox(),
      recentPlaces: (limit) => this.recentPlaces(limit),
      goBackSteps: (steps) => void this.goBack(steps).then(() => {
        if (!Platform.isMobile) this.focusText();
      }),
    });
    this.backBtn = nav.back;
    this.previousBtn = nav.previous;
    this.nextBtn = nav.next;
    this.titleTextEl = nav.title;
    this.omniEl = nav.omnibox;
    this.navCleanup = nav.cleanup ?? null;
  }

  private setNavTitle(full: string, short = full): void {
    this.titleForms = { full, short };
    this.titleTextEl.parentElement?.setAttribute("aria-label", `${full} — Buch und Kapitel wählen`);
    this.fitNavTitle();
  }

  /**
   * The full title where it fits, otherwise the short one: on the phone
   * „1. Thessalonicher 5“ showed as „1. Thessalo…“, and scrolled down the header
   * is the only place that says where one is. The button's label keeps the
   * full name.
   */
  private fitNavTitle(): void {
    const forms = this.titleForms;
    if (!forms || !this.titleTextEl) return;
    const el = this.titleTextEl;
    el.setText(forms.full);
    if (forms.short !== forms.full && el.clientWidth > 0 && el.scrollWidth > el.clientWidth) el.setText(forms.short);
  }

  /** Empties the search box and takes the focus away — which also collapses it in the compact header. */
  private closeOmnibox(): void {
    const hadFocus = this.omniEl.ownerDocument.activeElement === this.omniEl;
    this.omniEl.value = "";
    this.omniEl.parentElement?.removeClass("has-value");
    this.omniEl.blur();
    // Esc from the box: back to the text rather than to nowhere.
    if (hadFocus && !Platform.isMobile) this.focusText();
  }

  private buildTabs(bar: HTMLElement): void {
    bar.setAttribute("role", "tablist");
    bar.setAttribute("aria-label", "Ansichtsumschaltung");

    const track = bar.createDiv({ cls: "bsc-tab-track" });

    const bible = track.createEl("button", {
      cls: "bsc-tab is-active",
      attr: {
        role: "tab",
        id: `bsc-tab-bible-${this.idSuffix}`,
        "aria-selected": "true",
      },
    });
    this.bibleTabEl = bible;
    setIcon(bible.createSpan({ cls: "bsc-tab-icon" }), "book-open");
    bible.createSpan({ text: TAB_LABELS.text });
    bible.onclick = () => this.setPane("bible");

    this.studyTabEl = track.createEl("button", {
      cls: "bsc-tab",
      attr: {
        role: "tab",
        id: `bsc-tab-study-${this.idSuffix}`,
        "aria-selected": "false",
      },
    });
    this.refreshStudyTab();
    this.studyTabEl.onclick = () => this.setPane("study");

    const handleTabKey = (e: KeyboardEvent, target: "bible" | "study") => {
      const other = target === "bible" ? "study" : "bible";
      const nextPane =
        e.key === "ArrowRight" || e.key === "ArrowLeft" ? other : e.key === "Home" ? "bible" : e.key === "End" ? "study" : null;
      if (!nextPane) return;
      e.preventDefault();
      this.setPane(nextPane);
      (nextPane === "study" ? this.studyTabEl : bible).focus();
    };
    bible.addEventListener("keydown", (e) => handleTabKey(e, "bible"));
    this.studyTabEl.addEventListener("keydown", (e) => handleTabKey(e, "study"));
  }

  /**
   * Shows the study pane: in the narrow layout that means its tab, and where text
   * and study stand side by side there is nothing to switch.
   */
  showStudyPane(): void {
    if (this.narrow) this.setPane("study");
  }

  private setPane(pane: "bible" | "study"): void {
    // A pane hidden with display:none reads 0 and may lose its offset (WebKit on
    // iOS): remember where the visible one stood, so switching back lands there,
    // unless the pane has been rebuilt meanwhile (another chapter or verse).
    const scroller = (p: "bible" | "study") =>
      p === "bible" ? this.bodyEl : this.splitEl.querySelector<HTMLElement>(".bsc-study-scroll");
    const previous = this.splitEl.dataset.pane as "bible" | "study" | undefined;
    const hidden = previous && previous !== pane ? scroller(previous) : null;
    if (previous && hidden) this.paneScroll[previous] = { top: hidden.scrollTop, last: hidden.lastElementChild };
    this.splitEl.dataset.pane = pane;
    const shown = scroller(pane);
    const saved = this.paneScroll[pane];
    if (previous !== pane && shown && saved && saved.last === shown.lastElementChild && shown.scrollTop !== saved.top) {
      shown.scrollTop = saved.top;
    }
    for (const tab of Array.from(this.contentEl.querySelectorAll<HTMLElement>(".bsc-tab"))) {
      const active = tab === this.studyTabEl ? pane === "study" : pane === "bible";
      tab.toggleClass("is-active", active);
      tab.setAttribute("aria-selected", String(active));
      // Roving tabindex: the arrow keys move between the two, Tab passes them.
      tab.setAttribute("tabindex", active ? "0" : "-1");
    }
    this.linkTabPanels();
  }

  /**
   * Ties each tab to the pane it shows, so a screen reader announces a tab with
   * its panel. Only while the tabs are there: side by side (an iPad, a wide
   * window) the tab bar is hidden, and a panel named after a tab nobody can
   * reach is announced for nothing. The study pane is absent while it sits in a
   * leaf of its own.
   */
  private linkTabPanels(): void {
    const panels: [HTMLElement | null, HTMLElement | undefined, string][] = [
      [this.bodyEl ?? null, this.bibleTabEl, `bsc-panel-bible-${this.idSuffix}`],
      [this.splitEl?.querySelector<HTMLElement>(".bsc-study") ?? null, this.studyTabEl, `bsc-panel-study-${this.idSuffix}`],
    ];
    for (const [panel, tab, panelId] of panels) {
      if (!panel || !this.narrow) {
        tab?.removeAttribute("aria-controls");
        panel?.removeAttribute("role");
        panel?.removeAttribute("aria-labelledby");
        continue;
      }
      panel.setAttribute("role", "tabpanel");
      panel.id = panelId;
      if (tab) {
        panel.setAttribute("aria-labelledby", tab.getAttribute("id") ?? "");
        tab.setAttribute("aria-controls", panelId);
      }
    }
  }

  private openBookPicker(): void {
    new BookPickerModal(this.app, this.book, this.chapter, (book, chapter, verse) =>
      void this.gotoPosition(book, chapter, verse),
    ).open();
  }

  async gotoPosition(
    book: BibleBook,
    chapter: number,
    verse: number | null,
    endVerse: number | null = null,
    options: { record?: boolean } = {},
  ): Promise<void> {
    if (!this.restored) this.jumpedBeforeRestore = true;
    hidePopover();
    const targetChapter = Math.min(Math.max(chapter, 1), book.chapters);
    // A jump is remembered for „Zurück“; turning the page with the arrows or a
    // swipe is not — going back would otherwise walk through every chapter read.
    const moves = book.number !== this.book.number || targetChapter !== this.chapter;
    if (options.record !== false && moves) this.remember();
    this.book = book;
    this.chapter = targetChapter;
    this.activeVerse = verse;
    if (verse !== null && endVerse !== null && endVerse > verse) {
      this.activeVerseRange = { start: verse, end: endVerse };
    } else {
      this.activeVerseRange = null;
    }
    await this.drawChapter();
    this.app.workspace.requestSaveLayout();
  }

  /**
   * Opens a reference. The reader shows one chapter, so a passage across
   * chapters („1Mo 49:33-50:2“) opens at its first verse, marked to the end of
   * that chapter — as `showPassage` in main.ts does.
   */
  gotoRef(ref: ScriptureRef): Promise<void> {
    const end =
      ref.startVerse !== null && spansChapters(ref)
        ? chapterLastVerse(this.app, ref.book, ref.chapter, this.settings().bibleFolder)
        : ref.endVerse;
    return this.gotoPosition(ref.book, ref.chapter, ref.startVerse, end);
  }

  async refresh(options: { keepPosition?: boolean } = {}): Promise<void> {
    await this.drawChapter(options);
  }

  /** Returns to the place before the last jump. */
  /** Goes back `steps` places — one for the arrow, more from the history list. */
  async goBack(steps = 1): Promise<void> {
    let place: ReaderPlace | undefined;
    for (let i = 0; i < steps && this.history.length > 0; i++) place = this.history.pop();
    if (!place) return;
    hidePopover();
    this.book = place.book;
    this.chapter = place.chapter;
    this.activeVerse = place.verse;
    this.activeVerseRange =
      place.verse !== null && place.endVerse !== null && place.endVerse > place.verse
        ? { start: place.verse, end: place.endVerse }
        : null;
    await this.drawChapter({ scrollTop: place.scrollTop });
    this.app.workspace.requestSaveLayout();
  }

  /** Notes the place on screen for „Zurück“. */
  private remember(): void {
    this.history.push({
      book: this.book,
      chapter: this.chapter,
      verse: this.activeVerse,
      endVerse: this.activeVerseRange?.end ?? null,
      scrollTop: this.bodyEl?.scrollTop ?? 0,
      label: placeLabel(this.book, this.chapter, this.activeVerse, this.activeVerseRange?.end ?? null),
    });
    if (this.history.length > HISTORY_LIMIT) this.history.shift();
  }

  /**
   * The newest places of the history, each once — for the menu on „Zurück“ and
   * the list under the empty „Springen“ field (E26). A place visited twice is
   * listed once, at its newest visit — with its own position, so going there
   * still pops exactly the later places.
   */
  private recentPlaces(limit: number): RecentPlace[] {
    const places: RecentPlace[] = [];
    const listed = new Set<string>();
    [...this.history].reverse().slice(0, HISTORY_MENU_SIZE).forEach((place, index) => {
      if (listed.has(place.label) || places.length >= limit) return;
      listed.add(place.label);
      places.push({ label: place.label, steps: index + 1 });
    });
    return places;
  }

  /**
   * The places „Zurück“ knows, newest first — as „Verlauf“ in the JW Library.
   * A right-click or a long press on the arrow opens it.
   */
  private showHistory(anchor: MouseEvent | PointerEvent | HTMLElement): void {
    if (this.history.length === 0) return;
    // An element (from the keyboard) has no preventDefault; an event has.
    const below = typeof (anchor as MouseEvent).preventDefault === "function" ? null : (anchor as HTMLElement);
    if (!below) (anchor as MouseEvent).preventDefault();
    const menu = new Menu();
    for (const place of this.recentPlaces(HISTORY_MENU_SIZE)) {
      menu.addItem((item) =>
        item
          .setTitle(place.label)
          .setIcon("book-open")
          .onClick(() => void this.goBack(place.steps)),
      );
    }
    if (below) {
      const rect = below.getBoundingClientRect();
      menu.showAtPosition({ x: rect.left, y: rect.bottom }, below.ownerDocument);
    } else {
      menu.showAtMouseEvent(anchor as MouseEvent);
    }
  }

  /** „Zurück“ shows only with somewhere to go back to. */
  private syncBackButton(): void {
    this.backBtn?.toggleClass("is-hidden", this.history.length === 0);
  }

  /** Redraws only the study pane. */
  async refreshStudy(): Promise<void> {
    await this.study?.refresh();
  }

  // ------------------------------------------------------------------ Display

  private async drawChapter(options: { keepPosition?: boolean; scrollTop?: number } = {}): Promise<void> {
    if (!this.bodyEl) return;

    const run = ++this.drawRun;
    this.syncBackButton();
    // Book and chapter are captured: `this.book` can change while reading,
    // but the Markdown that was read belongs to these two.
    const book = this.book;
    const chapter = this.chapter;

    const settings = this.settings();
    this.setNavTitle(chapterTitle(book, chapter), book.chapters === 1 ? book.shortName : `${book.shortName} ${chapter}`);
    // At 1. Mose 1 and Offenbarung 22 the arrow leads nowhere: say so, instead of a click that does nothing.
    if (this.previousBtn) this.previousBtn.disabled = previousChapter(book, chapter) === null;
    if (this.nextBtn) this.nextBtn.disabled = nextChapter(book, chapter) === null;

    const markdown = await readChapter(this.app, book, chapter, settings.bibleFolder);

    // A newer pass has started meanwhile — this result is stale.
    if (run !== this.drawRun) return;

    const wasScrolled = this.bodyEl.scrollTop > 0;
    const previousScrollTop = this.bodyEl.scrollTop;
    // A pending release would reach for elements that are gone in a moment.
    this.hover.dispose();
    this.markerLayoutObserver?.disconnect();
    this.markerLayoutObserver = null;
    this.bodyEl.empty();

    if (markdown === null) {
      this.model = null;
      this.showMissing(chapterPath(book, chapter, settings.bibleFolder));
      await this.study?.setVerse(book, chapter, null);
      return;
    }

    this.model = buildChapterViewModel(book, chapter, markdown);
    this.drawModel(this.model);
    await this.study?.setVerse(book, chapter, this.activeVerse);

    // Once more here: `setVerse` reads notes and media, and in that gap a newer
    // pass may already have drawn a different chapter. Text and model then
    // belong to it — only the reading position below would still come from
    // this run, and would scroll inside someone else's chapter.
    if (run !== this.drawRun) return;

    this.refreshStudyTab();

    // When redrawing only because the file changed, the view should stay
    // where the reader was — not jump to the top and not pull the active verse
    // into the middle.
    if (options.scrollTop !== undefined) this.bodyEl.scrollTop = options.scrollTop;
    else if (options.keepPosition) this.bodyEl.scrollTop = previousScrollTop;
    else if (this.activeVerse !== null) this.scrollToVerse(this.activeVerse, wasScrolled);
    else this.bodyEl.scrollTop = 0;
  }

  private drawModel(model: ChapterViewModel): void {
    const chapter = this.bodyEl.createDiv({ cls: "bsc-chapter" });
    this.chapterEl = chapter;
    this.noteGutterEl = null;
    this.verseNumEls.clear();
    this.verseEls.clear();

    chapter.createEl("h1", { cls: "bsc-chapter-title", text: model.title });
    const subline = chapter.createDiv({ cls: "bsc-chapter-sub" });
    subline.createSpan({ cls: "bsc-chapter-group", text: `${model.testamentLabel} · ${model.categoryLabel}` });
    this.drawShortcutCues(chapter);

    if (model.verses.length === 0) {
      const box = chapter.createDiv({ cls: "bsc-empty" });
      const iconWrap = box.createDiv({ cls: "bsc-empty-icon" });
      setIcon(iconWrap, "file-question");
      box.createDiv({
        cls: "bsc-empty-title",
        text: "Keine Verse gefunden",
      });
      box.createDiv({
        cls: "bsc-empty-hint",
        text: "In dieser Datei wurden keine Verse gefunden. Erwartet wird je Vers eine Zeile „###### <Nummer>“.",
      });
      return;
    }

    /*
     * The Psalm's superscription, where the chapter has one.
     *
     * Deliberately with no verse number and nothing to click: `verseAt` finds
     * no verse for a selection inside it, so no menu appears.
     */
    if (model.superscription) {
      chapter.createDiv({ cls: "bsc-superscription", text: model.superscription });
    }

    this.drawVerses(chapter, model);
    // Anchored at the chapter's own top-left; each marker inside positions
    // itself from there once `layoutNoteMarkers` has measured the text. After
    // the verses in the DOM: before the title its markers were the first Tab
    // stops of the chapter.
    this.noteGutterEl = chapter.createDiv({ cls: "bsc-note-gutter" });
    this.drawChapterFooter(chapter, model);

    this.observeChapterLayout(chapter);

    // Every verse number now exists in the DOM — only now can a note
    // marker's line position be measured.
    this.layoutNoteMarkers();
  }

  /**
   * The chapter can reflow without the view receiving `onResize` — for
   * example, when the split handle changes the Bible column's width or a
   * hidden pane becomes visible again. Re-measure its gutter markers then.
   */
  private observeChapterLayout(chapter: HTMLElement): void {
    const Observer = (this.win as Window & { ResizeObserver?: typeof ResizeObserver }).ResizeObserver;
    if (typeof Observer !== "function") return;
    this.markerLayoutObserver?.disconnect();
    const observer = new Observer(() => this.layoutNoteMarkers());
    this.markerLayoutObserver = observer;
    observer.observe(chapter);
  }

  /** Draws the chapter's verses as one flowing run. This only builds the elements. */
  private drawVerses(chapter: HTMLElement, model: ChapterViewModel): void {
    drawPassage(chapter, model.verses, {
      verse: (container, verse) => this.drawVerseShell(container, verse),
    });
  }

  /**
   * A verse as an inline run inside the chapter container; its words come
   * from `drawVerseBody` (views/passage.ts).
   *
   * No row of its own: `.bsc-verse` sits inline, so consecutive verses wrap
   * together like the words of one paragraph — continuous reading flow.
   * The verse number stays a real `<button>`, opening the verse menu.
   */
  private drawVerseShell(container: HTMLElement, verse: VerseVM): HTMLElement {
    const wrap = container.createSpan({
      cls: "bsc-verse",
      attr: { "data-verse": String(verse.number) },
    });
    this.verseEls.set(verse.number, wrap);
    const inRange =
      this.activeVerseRange !== null &&
      verse.number >= this.activeVerseRange.start &&
      verse.number <= this.activeVerseRange.end;
    if (verse.number === this.activeVerse || inRange) wrap.addClass("is-active");
    wrap.addEventListener("mouseenter", () => this.hover.enter(verse.number));
    wrap.addEventListener("mouseleave", () => this.hover.leave(verse.number));

    const num = wrap.createEl("button", {
      cls: "bsc-verse-num",
      text: String(verse.number),
      /*
       * A click selects the verse and opens its menu: copy, and attach / copy
       * link behind the "…". The menu used to wait for a right-click or a long
       * press, which nobody finds on their own; it was kept off the click while
       * it was an 11-button toolbar, and it has been a short two-tier bar
       * since. Right-click still works.
       */
      attr: {
        "aria-label": `Vers ${verse.number} · Klick: Menü`,
        // It does open a menu: said for a screen reader as well.
        "aria-haspopup": "menu",
        tabindex: verse.number === (this.activeVerse ?? 1) ? "0" : "-1",
      },
    });
    this.verseNumEls.set(verse.number, num);
    num.onclick = (event) => {
      event.stopPropagation();
      void this.setActiveVerse(verse.number);
      this.showVerseMenu(verse.number, num.getBoundingClientRect());
    };
    num.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
      void this.setActiveVerse(verse.number);
      this.showVerseMenu(verse.number, num.getBoundingClientRect());
    });

    wrap.addEventListener("click", (event: MouseEvent) => {
      // The second click of a double-click is a word selection, not a menu request.
      if (event.detail > 1) return;
      const selection = this.win.getSelection();
      if (selection && !selection.isCollapsed && selection.toString().trim()) return;
      // A second click on the verse that is already active opens its menu,
      // unless this click is the one that just dismissed it.
      if (this.activeVerse === verse.number && this.activeVerseRange === null) {
        if (this.menuOpenAtPress) return;
        const anchor = this.verseNumEls.get(verse.number) ?? wrap;
        this.showVerseMenu(verse.number, anchor.getBoundingClientRect());
        return;
      }
      void this.setActiveVerse(verse.number);
    });
    return wrap;
  }

  private drawChapterFooter(container: HTMLElement, model: ChapterViewModel): void {
    const footer = container.createDiv({ cls: "bsc-chapter-footer" });

    const prev = previousChapter(model.book, model.chapter);
    const next = nextChapter(model.book, model.chapter);

    const navRow = footer.createDiv({ cls: "bsc-chapter-footer-nav" });

    if (prev) {
      const prevBtn = navRow.createEl("button", {
        cls: "bsc-footer-nav-btn bsc-footer-prev",
        attr: { "aria-label": `Zu ${prev.book.name} ${prev.chapter} wechseln` },
      });
      setIcon(prevBtn.createSpan({ cls: "bsc-footer-nav-icon" }), "chevron-left");
      prevBtn.createSpan({ text: `${prev.book.name} ${prev.chapter}` });
      prevBtn.onclick = () => void this.gotoPosition(prev.book, prev.chapter, null, null, { record: false });
    } else {
      navRow.createDiv({ cls: "bsc-footer-nav-spacer" });
    }

    if (next) {
      const nextBtn = navRow.createEl("button", {
        cls: "bsc-footer-nav-btn bsc-footer-next",
        attr: { "aria-label": `Zu ${next.book.name} ${next.chapter} wechseln` },
      });
      nextBtn.createSpan({ text: `${next.book.name} ${next.chapter}` });
      setIcon(nextBtn.createSpan({ cls: "bsc-footer-nav-icon" }), "chevron-right");
      nextBtn.onclick = () => void this.gotoPosition(next.book, next.chapter, null, null, { record: false });
    } else {
      navRow.createDiv({ cls: "bsc-footer-nav-spacer" });
    }

    this.updateVerseTabindices();
  }

  /**
   * Shortcut cues, shown once above the first verse until a plain key press (or
   * the close button) says the reader has found them. The chapter's end stays
   * with the way to the next chapter.
   */
  private drawShortcutCues(container: HTMLElement): void {
    if (this.settings().shortcutsLearned) return;
    // One quiet line: the one gesture nobody finds alone, and the way to the
    // rest. j/k and / are listed behind „Tastenkürzel“ — the first thing above
    // the Bible text should not be a row of keys.
    const cueRow = container.createDiv({ cls: "bsc-chapter-cues" });
    cueRow.createSpan({ cls: "bsc-footer-cue bsc-cue-pointer", text: "Vers anklicken: auswählen, nochmals: Menü und Studium" });
    cueRow.createSpan({ cls: "bsc-footer-cue bsc-cue-touch", text: "Vers antippen: auswählen, nochmals: Menü und Studium" });

    const helpBtn = cueRow.createEl("button", {
      cls: "bsc-footer-help-btn bsc-cue-keys",
      attr: { "aria-label": "Alle Tastenkürzel anzeigen (Kürzel: ?)" },
    });
    helpBtn.createEl("kbd", { cls: "bsc-kbd", text: "?" });
    helpBtn.createSpan({ text: "Tastenkürzel" });
    helpBtn.onclick = () => this.openShortcutsModal();

    const closeBtn = cueRow.createEl("button", {
      cls: "bsc-cues-close",
      attr: { "aria-label": "Hinweis ausblenden", type: "button" },
    });
    setIcon(closeBtn, "x");
    closeBtn.onclick = () => {
      this.settings().shortcutsLearned = true;
      cueRow.remove();
      this.focusText();
      this.layoutNoteMarkers();
      void this.saveSettingsSafely();
    };
  }

  /** Hover feedback for a verse. */
  private setVerseHover(verseNumber: number, on: boolean): void {
    this.verseEls.get(verseNumber)?.toggleClass("is-hovered", on);
  }

  private showMissing(path: string): void {
    drawMissingChapter(this.bodyEl, this.app, {
      folder: this.settings().bibleFolder,
      chapterName: `${this.book.name} ${this.chapter}`,
      path,
      useFolder: (folder) => {
        // The media index stays where it is: by default outside the Bible folder.
        this.settings().bibleFolder = folder;
        void this.saveSettingsSafely();
      },
    });
  }


  // ------------------------------------------------ Studienbereich platzieren

  /** Builds the embedded study pane (side-by-side on wide screens, tabbed on narrow ones). */
  private buildStudyPane(): void {
    this.study = new StudyPane(
      this.app,
      this.splitEl,
      this.settings,
      this.indexer,
      (verse) => this.plainTextOf(verse),
      this.media,
      this.excludeFolder,
      {
        persistSettings: () => this.persistSettings(),
        ignoreArchiveFolder: this.ignoreArchiveFolder,
      },
    );
    this.addChild(this.study);
  }

  private applyActiveVerseClasses(): void {
    for (const el of this.verseEls.values()) el.removeClass("is-active");
    if (this.activeVerseRange !== null) {
      for (let v = this.activeVerseRange.start; v <= this.activeVerseRange.end; v++) {
        this.verseEls.get(v)?.addClass("is-active");
      }
    } else if (this.activeVerse !== null) {
      this.verseEls.get(this.activeVerse)?.addClass("is-active");
    }
  }

  private showActiveVerse(verse: number | null, range: { start: number; end: number } | null): void {
    this.activeVerse = verse;
    this.activeVerseRange = range;
    this.applyActiveVerseClasses();
    this.updateVerseTabindices();
    this.refreshStudyTab();
  }

  private async setActiveVerse(num: number): Promise<void> {
    if (this.activeVerse === num && this.activeVerseRange === null) return;
    this.showActiveVerse(num, null);
    await this.study?.setVerse(this.book, this.chapter, num);
    this.app.workspace.requestSaveLayout();
  }

  /**
   * Puts the keyboard in the text: on the active verse's number (the Tab stop
   * of the roving order), else on the view. j/k and the arrows work from there.
   */
  focusText(): void {
    const target = this.verseNumEls.get(this.activeVerse ?? 1) ?? this.verseNumEls.values().next().value ?? null;
    // In the narrow layout the text may sit behind its tab: then the tab that is
    // showing takes the focus (a hidden element takes none).
    const shown = (el: HTMLElement | null | undefined) =>
      !!el && (typeof el.getClientRects !== "function" || el.getClientRects().length > 0);
    const tab = Array.from(this.contentEl.querySelectorAll<HTMLElement>(".bsc-tab.is-active")).find(shown);
    (shown(target) ? target! : (tab ?? this.contentEl)).focus({ preventScroll: true });
  }

  /**
   * Roving tabindex for verse numbers: only the active verse (or verse 1)
   * can be reached with a single Tab stop. The others remain reachable via
   * arrows / j / k, avoiding 100+ tab stops in long chapters.
   */
  private updateVerseTabindices(): void {
    const target = this.activeVerse ?? 1;
    for (const [num, el] of this.verseNumEls.entries()) {
      el.setAttribute("tabindex", num === target ? "0" : "-1");
      // Which verse is chosen, for a screen reader too (the fill is visual only).
      if (num === this.activeVerse) el.setAttribute("aria-current", "true");
      else el.removeAttribute("aria-current");
    }
  }

  /**
   * Label of the second tab.
   *
   * Kept short: the tab shares its width with „Bible“, and
   * „V. 2 (Persönliches Studium)“ never fitted — it was clipped and so neither
   * short nor complete. Which verse is meant is the piece of information that
   * matters.
   */
  private refreshStudyTab(): void {
    if (!this.studyTabEl) return;
    const label = studyTabLabel(this.activeVerse);
    /*
     * The button's children are replaced only when the label really changes.
     * This ran after every chapter draw, and a click that began on the button
     * just before (right after the book picker closed, a redraw is on its way)
     * lost its target between press and release: the browser then sends the
     * click to the common ancestor, and the first tab click seemed not to
     * arrive.
     */
    const current = this.studyTabEl.querySelector<HTMLElement>(".bsc-tab-label");
    if (current) {
      if (current.textContent !== label) current.setText(label);
      return;
    }
    this.studyTabEl.empty();
    setIcon(this.studyTabEl.createSpan({ cls: "bsc-tab-icon" }), "gem");
    this.studyTabEl.createSpan({ cls: "bsc-tab-label", text: label });
  }

  /**
   * The note-count markers, one per verse that has linked notes — or none.
   *
   * One place, not two: the same marker used to be built once while drawing
   * the verse and a second time while refreshing after an index change (as
   * `buildBadge`). It still is — this is that one place, called from both
   * `drawModel` and a background index update.
   *
   * Unlike the old per-verse badge, a marker's position cannot be decided
   * while its verse is being drawn: in continuous text a verse's line depends
   * on how everything before it wrapped, which the browser only knows once
   * the whole chapter exists in the DOM. So this runs once per chapter,
   * after every verse number is in place, and measures rather than assumes —
   * `getBoundingClientRect()` on each note-bearing verse's own number,
   * deferred one frame (`requestAnimationFrame`, as `scrollToVerse` already
   * does) so the browser has laid the text out first. `run` guards against a
   * newer `drawChapter` having already replaced this chapter by the time that
   * frame fires.
   */
  private layoutNoteMarkers(): void {
    const gutter = this.noteGutterEl;
    const chapter = this.chapterEl;
    const model = this.model;
    if (!gutter || !chapter || !model) return;
    const run = this.drawRun;

    if (this.markerLayoutRaf !== null) {
      if (typeof this.win.cancelAnimationFrame === "function") {
        this.win.cancelAnimationFrame(this.markerLayoutRaf);
      }
      this.markerLayoutRaf = null;
    }

    this.markerLayoutRaf = this.win.requestAnimationFrame(() => {
      this.markerLayoutRaf = null;
      if (run !== this.drawRun) return;

      // 1. READ PHASE (batch DOM measurements, skip verses without notes)
      const chapterRect = chapter.getBoundingClientRect();
      if (chapterRect.width <= 0 || chapterRect.height <= 0) return;
      const marked: MarkedVerse[] = [];

      for (const verse of model.verses) {
        const count = this.indexer.countFor(this.book, this.chapter, verse.number);
        const numEl = this.verseNumEls.get(verse.number);
        if (count === 0 || !numEl) continue;
        const numRect = numEl.getBoundingClientRect();
        if (numRect.width <= 0 || numRect.height <= 0) return;
        const baseTop = numRect.top - chapterRect.top;
        marked.push({ verseNumber: verse.number, count, baseTop });
      }

      // 2. WRITE PHASE (build into gutter without interleaved DOM reads)
      // If a marker currently held focus/hover, clear hover before replacing it.
      if (gutter.contains(gutter.ownerDocument?.activeElement ?? null)) {
        this.hover.clear();
      }
      drawNoteMarkers(gutter, groupByLine(marked), {
        verseNumber: (verse) => this.verseNumEls.get(verse),
        allVerseNumbers: () => this.verseNumEls.values(),
        enter: (verse) => this.hover.enter(verse),
        leave: (verse) => this.hover.leave(verse),
        enterMany: (verses) => this.hover.enterMany(verses),
        leaveMany: (verses) => this.hover.leaveMany(verses),
        open: (verse) => this.openStudyFor(verse),
      });
    });
  }

  /** Makes a verse active and, in the narrow layout, shows its study tab. */
  private openStudyFor(verseNumber: number): void {
    void this.setActiveVerse(verseNumber);
    if (this.narrow) this.setPane("study");
  }

  private scrollToVerse(num: number, withoutPulse = false): void {
    const target = this.verseEls.get(num);
    if (!target) return;
    const run = this.drawRun;
    if (this.scrollRaf !== null) {
      if (typeof this.win.cancelAnimationFrame === "function") {
        this.win.cancelAnimationFrame(this.scrollRaf);
      }
      this.scrollRaf = null;
    }
    this.scrollRaf = this.win.requestAnimationFrame(() => {
      this.scrollRaf = null;
      if (run !== this.drawRun || target.isConnected === false || !this.bodyEl) return;
      const offsetTop = target.getBoundingClientRect().top - this.bodyEl.getBoundingClientRect().top;
      this.bodyEl.scrollTop += offsetTop - this.bodyEl.clientHeight / 2 + target.offsetHeight / 2;
      if (withoutPulse) return;
      if (this.pulseTimer !== null) {
        this.win.clearTimeout(this.pulseTimer);
        for (const el of Array.from(this.bodyEl.querySelectorAll<HTMLElement>(".bsc-verse.is-pulsing"))) {
          el.removeClass("is-pulsing");
        }
      }
      const versesToPulse: HTMLElement[] = [];
      if (this.activeVerseRange) {
        for (let v = this.activeVerseRange.start; v <= this.activeVerseRange.end; v++) {
          const el = this.verseEls.get(v);
          if (el) versesToPulse.push(el);
        }
      } else {
        versesToPulse.push(target);
      }
      for (const el of versesToPulse) el.addClass("is-pulsing");
      this.pulseTimer = this.win.setTimeout(() => {
        for (const el of versesToPulse) el.removeClass("is-pulsing");
        this.pulseTimer = null;
      }, 1500);
    });
  }

  getActiveVerse(): number | null {
    return this.activeVerse;
  }

  /** Focuses the omnibox and selects its text. */
  focusOmnibox(): void {
    if (!this.omniEl) return;
    this.omniEl.focus();
    if (typeof this.omniEl.select === "function") {
      this.omniEl.select();
    }
  }

  /**
   * Steps to the next (+1) or previous (-1) verse in the current chapter.
   * Updates activeVerse and smoothly scrolls the newly activated verse into view if needed.
   */
  stepVerse(delta: 1 | -1): void {
    const verses = this.model?.verses;
    if (!verses || verses.length === 0) return;

    let targetVerse: number;
    if (this.activeVerse === null) {
      targetVerse = verses[0].number;
    } else {
      const idx = verses.findIndex((v) => v.number === this.activeVerse);
      if (idx === -1) {
        targetVerse = verses[0].number;
      } else {
        const nextIdx = idx + delta;
        if (nextIdx < 0 || nextIdx >= verses.length) return;
        targetVerse = verses[nextIdx].number;
      }
    }

    const wasFocused = this.bodyEl.contains(this.win.document?.activeElement ?? null);
    void this.setActiveVerse(targetVerse);
    this.scrollVerseIntoViewIfNeeded(targetVerse, true);
    if (wasFocused) {
      this.verseNumEls.get(targetVerse)?.focus({ preventScroll: true });
    }
  }

  /**
   * Smoothly scrolls the verse into view only if it is outside or near the edge of the viewport.
   */
  private scrollVerseIntoViewIfNeeded(verseNum: number, smooth = true): void {
    // „Weniger Bewegung“: the verse is placed at once.
    if (this.win.matchMedia?.("(prefers-reduced-motion: reduce)").matches) smooth = false;
    const target = this.verseEls.get(verseNum);
    if (!target) return;

    const bodyRect = this.bodyEl.getBoundingClientRect?.();
    const targetRect = target.getBoundingClientRect?.();
    if (bodyRect && targetRect && typeof bodyRect.top === "number" && typeof targetRect.top === "number") {
      const padding = 48;
      const isVisible = targetRect.top >= bodyRect.top + padding && targetRect.bottom <= bodyRect.bottom - padding;
      if (isVisible) return;

      let delta = 0;
      if (targetRect.top < bodyRect.top + padding) {
        delta = targetRect.top - (bodyRect.top + padding);
      } else if (targetRect.bottom > bodyRect.bottom - padding) {
        delta = targetRect.bottom - (bodyRect.bottom - padding);
      }
      const targetScroll = this.bodyEl.scrollTop + delta;
      if (smooth && typeof this.bodyEl.scrollTo === "function") {
        this.bodyEl.scrollTo({ top: targetScroll, behavior: "smooth" });
      } else {
        this.bodyEl.scrollTop = targetScroll;
      }
    } else {
      const scrollable = target as HTMLElement & {
        scrollIntoView?: (options?: ScrollIntoViewOptions) => void;
      };
      if (typeof scrollable.scrollIntoView === "function") {
        scrollable.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "nearest" });
      }
    }
  }

  /**
   * Handles keyboard shortcuts for the Bible reader.
   * Returns true if the event was handled.
   */
  handleKeyDown(event: KeyboardEvent): boolean {
    if (isImeComposing(event)) return false;
    // A key press on a tablet means a keyboard is attached: from now on the
    // keyboard button and the key cue show there too (see styles.css).
    const modifiers = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock", "NumLock", "ScrollLock"]);
    const bareEnter = event.key === "Enter" && !event.ctrlKey && !event.metaKey && !event.altKey;
    if (!modifiers.has(event.key) && !bareEnter) {
      this.contentEl.addClass("has-keyboard");
    }
    const handled = this.dispatchKey(event);
    if (handled) this.markShortcutsLearned(event);
    return handled;
  }

  /** The first handled plain key press ends the shortcut cues under the chapter. */
  private markShortcutsLearned(event: KeyboardEvent): void {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const settings = this.settings();
    if (settings.shortcutsLearned) return;
    settings.shortcutsLearned = true;
    this.contentEl.querySelector(".bsc-chapter-cues")?.remove();
    this.layoutNoteMarkers();
    void this.saveSettingsSafely();
  }

  private dispatchKey(event: KeyboardEvent): boolean {
    return dispatchReaderKey(this.keyHost(), event);
  }

  /** Registers reader shortcuts into the view's Obsidian Scope. */
  private registerReaderShortcuts(scope: Scope): void {
    registerReaderShortcuts(this.keyHost(), scope);
  }

  /** What the keyboard may ask of the reader (see `readerKeys.ts`). Read afresh on every key. */
  private keyHost(): ReaderKeyHost {
    return {
      activeVerse: () => this.activeVerse,
      busy: (target) =>
        this.isEditingText(target) || this.isModalOpen() || isPopoverOpen(),
      dialogOpen: () => this.isModalOpen(),
      isTab: (target) => this.isTab(target),
      keepsArrowDown: (target) => target === this.backBtn,
      isOmnibox: (target) => target === this.omniEl,
      focusOmnibox: () => this.focusOmnibox(),
      closeOmnibox: () => this.closeOmnibox(),
      openShortcuts: () => this.openShortcutsModal(),
      stepVerse: (delta) => this.stepVerse(delta),
      stepChapter: (direction) => this.stepChapter(direction),
      clearActiveVerse: () => void this.clearActiveVerse(),
      copyCitation: (verse) => this.copyActiveVerseCitation(verse),
      openVerseMenu: () => this.openActiveVerseMenu(),
      learned: (event) => this.markShortcutsLearned(event),
    };
  }

  /** Turns to the next (1) or previous (-1) chapter, as the arrows in the header do. */
  private stepChapter(direction: 1 | -1): void {
    const target = direction === 1 ? nextChapter(this.book, this.chapter) : previousChapter(this.book, this.chapter);
    if (target) void this.gotoPosition(target.book, target.chapter, null, null, { record: false });
  }

  private isTab(target: EventTarget | null): boolean {
    return (target as { getAttribute?: (name: string) => string | null } | null)?.getAttribute?.("role") === "tab";
  }

  /** Opens the keyboard shortcuts cheatsheet modal. */
  openShortcutsModal(): void {
    new ShortcutsModal(this.app).open();
  }

  /** Clears active verse selection. */
  private async clearActiveVerse(): Promise<void> {
    if (this.activeVerse === null) return;
    this.activeVerse = null;
    this.activeVerseRange = null;
    this.applyActiveVerseClasses();
    this.updateVerseTabindices();
    this.refreshStudyTab();
    await this.study?.setVerse(this.book, this.chapter, null);
    this.app.workspace.requestSaveLayout();
  }

  /** Copies active verse citation to clipboard. */
  private copyActiveVerseCitation(verseNumber: number): void {
    const text = this.plainTextOf(verseNumber);
    if (!text) {
      new Notice("Der Verstext konnte nicht gelesen werden.\nPrüfe, ob die Kapiteldatei im Bibelordner vorhanden ist.", 0);
      return;
    }
    const citation = quoteWithSource(text, this.refFor(verseNumber));
    void this.copyToClipboard(citation, `Vers ${verseNumber} mit Quellenangabe kopiert.`);
  }

  /** Opens the verse menu for currently active verse. */
  private openActiveVerseMenu(): void {
    if (this.activeVerse === null) return;
    const numEl = this.verseNumEls.get(this.activeVerse);
    const rect =
      numEl?.getBoundingClientRect() ?? this.verseEls.get(this.activeVerse)?.getBoundingClientRect();
    if (!rect) return;
    this.showVerseMenu(this.activeVerse, rect);
  }

  private isEditingText(target?: EventTarget | null): boolean {
    const raw = target ?? this.contentEl?.ownerDocument?.activeElement;
    if (!raw || typeof raw !== "object") return false;
    const el = raw as { tagName?: string; tag?: string; isContentEditable?: boolean };
    const tag = (el.tagName ?? el.tag ?? "").toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select") return true;
    if (el.isContentEditable) return true;
    return false;
  }

  /** A dialog is open: Obsidian hangs every one into the document as `.modal-container`. */
  private isModalOpen(): boolean {
    const doc = this.contentEl?.ownerDocument;
    return !!doc?.querySelector?.(".modal-container");
  }

  private plainTextOf(verse: number): string | null {
    return this.model?.verses.find((v) => v.number === verse)?.plainText ?? null;
  }

  /**
   * Does this path belong to the chapter currently on screen?
   *
   * Compared against `this.model` and not against `this.book`: the model
   * belongs to the drawn text, the two fields only to the most recently
   * requested reference. Both sides are normalised to NFC — on macOS the
   * umlaut sits decomposed on disk.
   */
  private isDisplayedChapterFile(path: string): boolean {
    // The chapter in view, also while its file is missing — not the drawn model,
    // which does not exist then.
    const expected = chapterPath(this.book, this.chapter, this.settings().bibleFolder);
    return normalizePath(path) === normalizePath(expected);
  }

  /** Puts text on the clipboard and only then reports success (see `ui/clipboard.ts`). */
  private copyToClipboard(text: string, message: string): Promise<void> {
    return copyWithNotice(text, message);
  }

  private refFor(verse: number): ScriptureRef {
    return { book: this.book, chapter: this.chapter, startVerse: verse, endVerse: verse };
  }

  // ------------------------------------------------------------------- Menüs

  /** What the menus may ask of the reader (see `readerMenus.ts`). */
  private menuHost(): ReaderMenuHost {
    return {
      win: () => this.win,
      body: () => this.bodyEl,
      showMenu: (entries, anchor, label, below) => this.showMenu(entries, anchor, label, below),
      verseAt: (node) => this.verseAt(node),
      reference: (first, last = first) => ({ ...this.refFor(first), endVerse: last }),
      plainTextOf: (verse) => this.plainTextOf(verse),
      setActiveVerse: (verse) => void this.setActiveVerse(verse),
      copyCitation: (verse) => this.copyActiveVerseCitation(verse),
      attachMedium: (verse) => this.attachMedium(verse),
      copyToClipboard: (text, message) => void this.copyToClipboard(text, message),
    };
  }

  private showVerseMenu(verseNumber: number, anchor: DOMRect): void {
    showVerseMenu(this.menuHost(), verseNumber, anchor);
  }

  private checkSelection(): void {
    this.selectionMenu.check(this.menuHost());
  }

  /** Shows a menu in this view's window. */
  private showMenu(entries: PopoverEntry[], anchor: DOMRect, label?: string, below?: boolean): void {
    // Bounded by the text area: beside it, never over the header above it.
    showPopover(entries, anchor, this.contentEl.ownerDocument, {
      label,
      below,
      bounds: this.bodyEl.getBoundingClientRect(),
      app: this.app,
    });
  }

  /** The verse a selection boundary lies in — `null` outside every verse, e.g. in a superscription. */
  private verseAt(node: Node | null): number | null {
    const element = node?.nodeType === Node.TEXT_NODE ? node.parentElement : (node as HTMLElement | null);
    const line = element?.closest?.<HTMLElement>(".bsc-verse");
    if (!line || !this.bodyEl.contains(line)) return null;
    return Number(line.dataset.verse);
  }

  /** Opens the media picker for a verse. */
  private attachMedium(verseNumber: number): void {
    const book = this.book;
    const chapter = this.chapter;
    new MediaPickerModal(this.app, (file) => {
      void (async () => {
        try {
          await this.media.linkMedium(book, chapter, verseNumber, file);
          await this.study?.refresh();
        } catch (error) {
          console.warn("[Bible Study Companion] Could not attach medium:", error);
          failureNotice("Das Medium konnte nicht verknüpft werden.", error, "Versuche es erneut.");
        }
      })();
    }).open();
  }
}
