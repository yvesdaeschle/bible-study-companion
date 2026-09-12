import { ItemView, Notice, Scope, TFile, WorkspaceLeaf, setIcon } from "obsidian";
import type { BibleBook, HighlightColor, ScriptureRef } from "../core/types";
import type { BibleStudySettings } from "../core/settings";
import { BIBLE_BOOKS, bookByNumber } from "../data/bibleBooks";
import { parseReference } from "../core/referenceParser";
import { nextChapter, previousChapter } from "../core/navigation";
import { readSwipe, amRand } from "../core/swipe";
import {
  buildChapterViewModel,
  type ChapterViewModel,
  type VerseVM,
} from "../core/chapterViewModel";
import { chapterPath, normalizePath } from "../core/pathResolver";
import { translationLabel } from "../core/languageService";
import {
  applyHighlight,
  highlightWholeVerse,
  recolorHighlight,
  removeHighlight,
  highlightText,
  countHighlights,
  type OpResult,
} from "../core/highlightOps";
import { readChapter } from "../obsidian/vaultAccess";
import { changeVerseHighlight } from "../obsidian/highlightWriter";
import { createVerseNote } from "../obsidian/noteManager";
import type { VaultVerseIndexer } from "../indexers/VaultVerseIndexer";
import type { MediaIndexManager } from "../indexers/MediaIndexManager";
import { BookPickerModal } from "../modals/BookPickerModal";
import { StudyPane } from "./StudyPane";
import { MediaPickerModal } from "../modals/MediaPickerModal";
import { showPopover, hidePopover, isPopoverOpen } from "../ui/Popover";
import { openExternal } from "../render/scriptureCard";
import {
  verseMenu,
  selectionMenu,
  highlightMenu,
  type PopoverEntry,
} from "../core/menus";
import { ConfirmModal } from "../modals/ConfirmModal";
import { registerEditorShortcuts } from "./noteEditorKeymap";

export const BIBLE_VIEW_TYPE = "bible-reader-view";

/** Below this width the two columns become a pair of tabs. */
const SCHMAL_AB = 650;

/** The second tab's label while no verse is selected. */
const STUDY_WITHOUT_VERSE = "Studium";

interface ReaderState {
  bookNumber: number;
  chapter: number;
  verse: number | null;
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

  private titleTextEl!: HTMLElement;
  private omniEl!: HTMLInputElement;
  private bodyEl!: HTMLElement;
  private splitEl!: HTMLElement;
  private studyTabEl!: HTMLElement;
  private study!: StudyPane;

  /** The displayed chapter's model — the basis for notes and colours. */
  private model: ChapterViewModel | null = null;
  /** Unmodified content of the chapter file. */
  private rawChapter: string | null = null;
  private narrow = false;
  /**
   * Running number of the draw.
   *
   * `drawChapter` reads the chapter file with `await`. Two jumps in quick
   * succession — twice on ›, or the omnibox while the previous chapter is
   * still loading — can come back in reverse order. Without this counter the
   * older result then drew over the newer one: the screen showed one chapter's
   * header and another one's text, and a click on a colour wrote into the file
   * that was not even visible.
   */
  private drawRun = 0;
  /** Unregisters the index listener on close. */
  private unsubscribe: (() => void) | null = null;
  /** The debounced look at the text selection. */
  private selectionPending: number | null = null;
  /**
   * The selection the menu last opened for.
   *
   * On the desktop two routes report — `mouseup` and the debounced
   * `selectionchange` — and without this identifier the second one rebuilt the
   * menu straight away. It would look like a flicker.
   */
  private lastSelection: string | null = null;
  /** Start of the swipe gesture in progress, while one is running. */
  private swipeStart: { x: number; y: number; zeit: number } | null = null;

  constructor(
    leaf: WorkspaceLeaf,
    private settings: () => BibleStudySettings,
    private indexer: VaultVerseIndexer,
    private media: MediaIndexManager,
    /** Excludes a folder from the mention search — passed on to StudyPane. */
    private excludeFolder: (folder: string) => Promise<void>,
  ) {
    super(leaf);
    this.scope = new Scope(this.app.scope);
  }

  override getViewType(): string {
    return BIBLE_VIEW_TYPE;
  }

  override getDisplayText(): string {
    return "Bibel";
  }

  override getIcon(): string {
    return "book-open";
  }

  override getState(): Record<string, unknown> {
    return {
      bookNumber: this.book.number,
      chapter: this.chapter,
      verse: this.activeVerse,
    } satisfies ReaderState as unknown as Record<string, unknown>;
  }

  override async setState(state: unknown, result: unknown): Promise<void> {
    const s = state as Partial<ReaderState> | null;
    const book = bookByNumber(s?.bookNumber ?? 1);
    if (book) {
      this.book = book;
      const chapter = s?.chapter ?? 1;
      this.chapter = chapter >= 1 && chapter <= book.chapters ? chapter : 1;
      this.activeVerse = s?.verse ?? null;
    }
    await super.setState(state, result as never);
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

    this.study = new StudyPane(
      this.app,
      this.splitEl,
      this.settings,
      this.indexer,
      (verse) => this.plainTextOf(verse),
      (verse) => this.rawTextOf(verse),
      this.media,
      this.excludeFolder,
    );
    // Registered as a child: Obsidian then tears down the components created
    // while rendering the note previews.
    this.addChild(this.study);

    // Register the note editor's shortcuts in the view's scope so Obsidian
    // does not intercept them globally. Which key does what lives in
    // views/noteEditorKeymap.ts — the same list the study pane and the window
    // listener use.
    if (this.scope && typeof this.scope.register === "function") {
      registerEditorShortcuts(
        this.scope,
        () => this.study ?? null,
        () => this.study?.isEditorActive() ?? false,
      );
    }

    // Menu 2 hangs off mouse release: only then is the selection settled.
    this.registerDomEvent(this.bodyEl, "mouseup", () => {
      this.win.setTimeout(() => this.checkSelection(), 0);
    });

    /*
     * On the phone there is no `mouseup` that ends a selection.
     *
     * There you select with a long press and then drag two handles; the
     * handles belong to the operating system, and the release does not reach
     * the page as a mouse event. Only `selectionchange` on the document is
     * reported. Without this listener the selection menu never appeared on
     * mobile — highlighting from a selection, „Notiz aus Auswahl“ and „Mit
     * Quellenangabe kopieren“ were all unreachable there.
     *
     * Debounced, because `selectionchange` arrives continuously while
     * dragging: the menu should open once the selection settles, not on every
     * pixel.
     */
    this.registerDomEvent(this.contentEl.ownerDocument, "selectionchange", () => {
      if (this.selectionPending !== null) this.win.clearTimeout(this.selectionPending);
      this.selectionPending = this.win.setTimeout(() => {
        this.selectionPending = null;
        this.checkSelection();
      }, 300);
    });

    /*
     * Turning pages with your thumb.
     *
     * Swiping left means forward, right means back. On the phone the arrows in
     * the header are the only way to the next chapter and sit right at the top
     * — one-handed you cannot reach them without shifting your grip.
     *
     * `passive: true` on all three: the gesture is only read, never cancelled.
     * A non-passive listener on `touchstart` makes scrolling noticeably janky
     * on every phone.
     */
    this.registerDomEvent(
      this.bodyEl,
      "touchstart",
      (event: TouchEvent) => {
        // More than one finger means zooming.
        if (event.touches.length !== 1) {
          this.swipeStart = null;
          return;
        }
        const finger = event.touches[0];
        // At the edge Obsidian pulls out its sidebars; the gesture is its own.
        if (amRand(finger.clientX, this.win.innerWidth)) {
          this.swipeStart = null;
          return;
        }
        this.swipeStart = { x: finger.clientX, y: finger.clientY, zeit: Date.now() };
      },
      { passive: true },
    );

    this.registerDomEvent(
      this.bodyEl,
      "touchend",
      (event: TouchEvent) => {
        const start = this.swipeStart;
        this.swipeStart = null;
        if (!start || event.changedTouches.length !== 1) return;

        // Anyone who selected text meant to highlight, not to turn the page —
        // and the selection menu may already be open.
        const selection = this.win.getSelection();
        if (selection && !selection.isCollapsed && selection.toString().trim()) return;
        if (isPopoverOpen()) return;

        const finger = event.changedTouches[0];
        const richtung = readSwipe({
          dx: finger.clientX - start.x,
          dy: finger.clientY - start.y,
          durationMs: Date.now() - start.zeit,
        });
        if (!richtung) return;

        const target =
          richtung === "vor"
            ? nextChapter(this.book, this.chapter)
            : previousChapter(this.book, this.chapter);
        // At the start of 1. Mose and the end of Offenbarung it stops.
        if (target) void this.gotoPosition(target.book, target.chapter, null);
      },
      { passive: true },
    );

    // A phone call, an app switch: the gesture does not count as finished.
    this.registerDomEvent(
      this.bodyEl,
      "touchcancel",
      () => {
        this.swipeStart = null;
      },
      { passive: true },
    );

    // When the index changes in the background, badges and cards follow.
    this.unsubscribe = this.indexer.onUpdate(() => {
      this.refreshBadges();
      void this.study.refresh();
    });

    /*
     * When the displayed chapter file changes, it is redrawn.
     *
     * The indexer is no use for this: it explicitly skips the Bible folder.
     * Without this listener a second Bible view — or one beside an open editor
     * window, or behind a running sync — showed stale text indefinitely, and
     * the positions and highlight indices in it pointed at something that no
     * longer existed. `applyToVerse` catches that now; this makes sure it does
     * not arise in the first place.
     */
    this.registerEvent(
      this.app.vault.on("modify", (file) => {
        if (!(file instanceof TFile)) return;
        if (!this.isDisplayedChapterFile(file.path)) return;
        // The open menu belongs to text that no longer exists in that form.
        hidePopover();
        void this.drawChapter({ keepPosition: true });
      }),
    );

    // Obsidian only calls onResize on a real size change. The default opening
    // location is the right sidebar — the view is narrow there from the start,
    // and without this nudge it would stay in the two-column layout until the
    // first drag on the edge.
    this.onResize();

    await this.drawChapter();
  }

  override async onClose(): Promise<void> {
    if (this.selectionPending !== null) this.win.clearTimeout(this.selectionPending);
    this.selectionPending = null;
    hidePopover();
    this.unsubscribe?.();
    this.unsubscribe = null;
    await this.study?.dispose();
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

  /** Obsidian's own hook — more reliable than a ResizeObserver. */
  override onResize(): void {
    const narrow = this.contentEl.clientWidth < SCHMAL_AB;
    if (narrow === this.narrow) return;
    this.narrow = narrow;
    this.contentEl.toggleClass("is-narrow", narrow);
    if (!narrow) this.setPane("bible");
  }

  // ---------------------------------------------------------------- Navigation

  private buildNav(bar: HTMLElement): void {
    const back = bar.createEl("button", {
      cls: "bsc-nav-arrow",
      attr: { "aria-label": "Vorheriges Kapitel" },
    });
    setIcon(back, "chevron-left");
    back.onclick = () => {
      const target = previousChapter(this.book, this.chapter);
      if (target) void this.gotoPosition(target.book, target.chapter, null);
    };

    const title = bar.createEl("button", {
      cls: "bsc-nav-title",
      attr: { "aria-label": "Buch und Kapitel wählen" },
    });
    this.titleTextEl = title.createSpan();
    setIcon(title.createSpan({ cls: "bsc-nav-chevron" }), "chevron-down");
    title.onclick = () => this.openBookPicker();

    const vor = bar.createEl("button", {
      cls: "bsc-nav-arrow",
      attr: { "aria-label": "Nächstes Kapitel" },
    });
    setIcon(vor, "chevron-right");
    vor.onclick = () => {
      const target = nextChapter(this.book, this.chapter);
      if (target) void this.gotoPosition(target.book, target.chapter, null);
    };

    const omniWrapper = bar.createDiv({ cls: "bsc-omnibox" });
    setIcon(omniWrapper.createSpan({ cls: "bsc-omnibox-icon" }), "search");
    this.omniEl = omniWrapper.createEl("input", {
      attr: {
        type: "text",
        placeholder: "Sprung zu Vers …  z. B. 1Mo 49:14 · gen 1:3 · mt 24:14",
      },
    });
    this.omniEl.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        this.omniEl.blur();
        return;
      }
      if (event.key !== "Enter") return;
      const reference = parseReference(this.omniEl.value);
      if (!reference) {
        new Notice(`„${this.omniEl.value}“ ist keine erkennbare Bibelstelle.`);
        return;
      }
      void this.gotoPosition(reference.book, reference.chapter, reference.startVerse);
      this.omniEl.value = "";
      this.omniEl.blur();
    });
  }

  private buildTabs(bar: HTMLElement): void {
    const bibel = bar.createEl("button", { cls: "bsc-tab is-active" });
    setIcon(bibel.createSpan({ cls: "bsc-tab-icon" }), "book-open");
    bibel.createSpan({ text: "Bibel" });
    bibel.onclick = () => this.setPane("bible");

    this.studyTabEl = bar.createEl("button", {
      cls: "bsc-tab",
    });
    this.refreshStudyTab();
    this.studyTabEl.onclick = () => this.setPane("study");
  }

  private setPane(pane: "bible" | "study"): void {
    this.splitEl.dataset.pane = pane;
    for (const tab of Array.from(this.contentEl.querySelectorAll<HTMLElement>(".bsc-tab"))) {
      tab.toggleClass("is-active", tab === this.studyTabEl ? pane === "study" : pane === "bible");
    }
  }

  private openBookPicker(): void {
    new BookPickerModal(this.app, this.book, this.chapter, (book, chapter, verse) => {
      void this.gotoPosition(book, chapter, verse);
    }).open();
  }

  async gotoPosition(book: BibleBook, chapter: number, verse: number | null): Promise<void> {
    hidePopover();
    this.book = book;
    this.chapter = Math.min(Math.max(chapter, 1), book.chapters);
    this.activeVerse = verse;
    await this.drawChapter();
    this.app.workspace.requestSaveLayout();
  }

  async refresh(): Promise<void> {
    await this.drawChapter();
  }

  /** Redraws only the study pane. */
  async refreshStudy(): Promise<void> {
    await this.study?.refresh();
  }

  // ------------------------------------------------------------------ Anzeige

  private async drawChapter(optionen: { keepPosition?: boolean } = {}): Promise<void> {
    if (!this.bodyEl) return;

    const run = ++this.drawRun;
    // Book and chapter are captured: `this.book` can change while reading,
    // but the Markdown that was read belongs to these two.
    const book = this.book;
    const chapter = this.chapter;

    const settings = this.settings();
    this.titleTextEl.setText(`${book.name} ${chapter}`);

    const markdown = await readChapter(this.app, book, chapter, settings.bibleFolder);

    // A newer pass has started meanwhile — this result is stale.
    if (run !== this.drawRun) return;

    const warGescrollt = this.bodyEl.scrollTop > 0;
    const previousScrollTop = this.bodyEl.scrollTop;
    this.bodyEl.empty();

    this.rawChapter = markdown;

    if (markdown === null) {
      this.model = null;
      this.showMissing(chapterPath(book, chapter, settings.bibleFolder));
      await this.study.setVerse(book, chapter, null);
      return;
    }

    this.model = buildChapterViewModel(book, chapter, markdown);
    this.drawModel(this.model);
    await this.study.setVerse(book, chapter, this.activeVerse);

    // Once more here: `setVerse` reads notes and media, and in that gap a newer
    // pass may already have drawn a different chapter. Text and model then
    // belong to it — only the reading position below would still come from
    // this run, and would scroll inside someone else's chapter.
    if (run !== this.drawRun) return;

    this.refreshStudyTab();

    // When redrawing only because the file changed, the view should stay
    // where the reader was — not jump to the top and not pull the active verse
    // into the middle.
    if (optionen.keepPosition) this.bodyEl.scrollTop = previousScrollTop;
    else if (this.activeVerse !== null) this.scrollToVerse(this.activeVerse, warGescrollt);
    else this.bodyEl.scrollTop = 0;
  }

  private drawModel(model: ChapterViewModel): void {
    const chapter = this.bodyEl.createDiv({ cls: "bsc-chapter" });

    chapter.createEl("h1", { cls: "bsc-chapter-title", text: model.title });
    const unterzeile = chapter.createDiv({ cls: "bsc-chapter-sub" });
    unterzeile.createSpan({
      cls: "bsc-badge",
      text: translationLabel(this.settings().language),
    });
    unterzeile.createSpan({ text: `${model.testamentLabel} · ${model.categoryLabel}` });

    if (model.verses.length === 0) {
      chapter.createDiv({
        cls: "bsc-leer",
        text: "In dieser Datei wurden keine Verse gefunden. Erwartet wird je Vers eine Zeile „###### <Nummer>“.",
      });
      return;
    }

    for (const verse of model.verses) this.drawVerse(chapter, verse);
  }

  private drawVerse(chapter: HTMLElement, verse: VerseVM): void {
    const line = chapter.createDiv({
      cls: "bsc-verse",
      attr: { "data-verse": String(verse.number) },
    });
    if (verse.number === this.activeVerse) line.addClass("is-active");

    const nummernSpalte = line.createDiv({ cls: "bsc-verse-num-col" });
    const num = nummernSpalte.createEl("button", {
      cls: "bsc-verse-num",
      text: String(verse.number),
      attr: { "aria-label": `Vers ${verse.number} — Menü öffnen` },
    });
    num.onclick = (event) => {
      event.stopPropagation();
      void this.setActiveVerse(verse.number);
      this.showVerseMenu(verse.number, num.getBoundingClientRect());
    };

    this.buildBadge(nummernSpalte, verse.number);

    const text = line.createDiv({ cls: "bsc-verse-text" });
    for (const piece of verse.segments) {
      const span = text.createSpan({
        text: piece.text,
        attr: { "data-plain-start": String(piece.plainStart) },
      });
      if (!piece.color) continue;

      span.addClass("bsc-highlight");
      span.dataset.color = piece.color;
      span.dataset.hlIndex = String(piece.highlightIndex);
      span.setAttribute("aria-label", "Markierung — Menü öffnen");
      span.onclick = (event) => {
        event.stopPropagation();
        void this.setActiveVerse(verse.number);
        this.showHighlightMenu(
          verse.number,
          piece.highlightIndex,
          piece.color as HighlightColor,
          span.getBoundingClientRect(),
        );
      };
    }

    line.addEventListener("click", () => {
      const selection = this.win.getSelection();
      if (selection && !selection.isCollapsed && selection.toString().trim()) return;
      void this.setActiveVerse(verse.number);
    });
  }

  private showMissing(path: string): void {
    const box = this.bodyEl.createDiv({ cls: "bsc-leer" });
    box.createDiv({ text: `${this.book.name} ${this.chapter} wurde nicht gefunden.` });
    box.createEl("code", { text: path });
    box.createDiv({
      cls: "bsc-leer-hinweis",
      text: "Stimmt der Bibel-Ordnerpfad in den Einstellungen?",
    });
  }

  private async setActiveVerse(num: number): Promise<void> {
    if (this.activeVerse === num) return;
    this.activeVerse = num;
    for (const el of Array.from(this.bodyEl.querySelectorAll<HTMLElement>(".bsc-verse"))) {
      el.toggleClass("is-active", el.dataset.verse === String(num));
    }
    this.refreshStudyTab();
    await this.study.setVerse(this.book, this.chapter, num);
    this.app.workspace.requestSaveLayout();
  }

  /**
   * Label of the second tab.
   *
   * Kept short: the tab shares its width with „Bibel“, and
   * „V. 2 (Persönliches Studium)“ never fitted — it was clipped and so neither
   * short nor complete. Which verse is meant is the piece of information that
   * matters.
   */
  private refreshStudyTab(): void {
    if (!this.studyTabEl) return;
    this.studyTabEl.empty();
    setIcon(this.studyTabEl.createSpan({ cls: "bsc-tab-icon" }), "gem");
    this.studyTabEl.createSpan({
      text: this.activeVerse === null ? STUDY_WITHOUT_VERSE : `Vers ${this.activeVerse}`,
    });
  }

  /**
   * The badge with the number of linked notes — or nothing.
   *
   * One place, not two: the same button used to be created once while drawing
   * the verse and a second time while refreshing after an index change. The
   * two versions had already drifted apart (one set a `data-badge`, the other
   * did not), and the next change would have made the same choice twice over.
   *
   * The badge sits below the number, not beside it: the column has a fixed
   * width so the reading edge does not flutter from verse to verse.
   */
  private buildBadge(column: HTMLElement, verseNumber: number): void {
    const count = this.indexer.countFor(this.book, this.chapter, verseNumber);
    if (count === 0) return;

    const badge = column.createEl("button", {
      cls: "bsc-verse-badge",
      attr: { "aria-label": `${count} verknüpfte Notiz${count > 1 ? "en" : ""} anzeigen` },
    });
    setIcon(badge.createSpan(), "notebook-pen");
    badge.createSpan({ text: String(count) });
    badge.onclick = (event) => {
      event.stopPropagation();
      void this.setActiveVerse(verseNumber);
      if (this.narrow) this.setPane("study");
    };
  }

  /** Redraws only the badges, without touching the whole chapter. */
  private refreshBadges(): void {
    if (!this.model) return;
    for (const verse of this.model.verses) {
      const line = this.bodyEl.querySelector<HTMLElement>(
        `.bsc-verse[data-verse="${verse.number}"]`,
      );
      const column = line?.querySelector<HTMLElement>(".bsc-verse-num-col");
      if (!column) continue;

      column.querySelector(".bsc-verse-badge")?.remove();
      this.buildBadge(column, verse.number);
    }
  }

  private scrollToVerse(num: number, withoutPulse = false): void {
    const target = this.bodyEl.querySelector<HTMLElement>(`.bsc-verse[data-verse="${num}"]`);
    if (!target) return;
    this.win.requestAnimationFrame(() => {
      const abstand = target.getBoundingClientRect().top - this.bodyEl.getBoundingClientRect().top;
      this.bodyEl.scrollTop += abstand - this.bodyEl.clientHeight / 2 + target.offsetHeight / 2;
      if (withoutPulse) return;
      target.addClass("is-pulsing");
      this.win.setTimeout(() => target.removeClass("is-pulsing"), 1600);
    });
  }

  // ------------------------------------------------------------ Verstexte

  private plainTextOf(verse: number): string | null {
    return this.model?.verses.find((v) => v.number === verse)?.plainText ?? null;
  }

  /**
   * Verse text including markup, exactly as it sits in the file.
   *
   * It could not be reassembled losslessly from the segments — the colour
   * emoji is already split off there, so every highlight would come back
   * yellow. Hence the excerpt is taken from the chapter text.
   */
  private rawTextOf(verse: number): string | null {
    const vm = this.model?.verses.find((v) => v.number === verse);
    if (!vm || this.rawChapter === null) return null;
    return this.rawChapter.slice(vm.textStart, vm.textEnd);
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
    const model = this.model;
    if (!model) return false;
    const expected = chapterPath(model.book, model.chapter, this.settings().bibleFolder);
    return normalizePath(path) === normalizePath(expected);
  }

  /**
   * Puts text on the clipboard and only then reports success.
   *
   * Before, the „Kopiert“ notice appeared regardless of whether it worked: the
   * promise from `clipboard.writeText` was thrown away. When it fails — denied
   * permission, no secure context — the user had the confirmation and nothing
   * on the clipboard.
   */
  private async copyToClipboard(text: string, message: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      new Notice(message);
    } catch (error) {
      new Notice(`In die Zwischenablage kopieren ist fehlgeschlagen: ${String(error)}`);
    }
  }

  private refFor(verse: number): ScriptureRef {
    return { book: this.book, chapter: this.chapter, startVerse: verse, endVerse: verse };
  }

  // ------------------------------------------------------------------- Menüs

  private showVerseMenu(verseNumber: number, anchor: DOMRect): void {
    this.showMenu(
      verseMenu({
        reference: this.refFor(verseNumber),
        language: this.settings().language,
        createNoteCmd: () => void this.createNote(verseNumber),
        attachMedium: () => {
          void this.setActiveVerse(verseNumber);
          this.attachMedium(verseNumber);
        },
        openExternal: (url) => openExternal(this.win, url),
        copyToClipboard: (text, message) => void this.copyToClipboard(text, message),
        colorVerse: (color) => void this.highlightWholeVerseCmd(verseNumber, color),
      }),
      anchor,
    );
  }

  /**
   * Highlights the whole verse — and asks first if anything would be lost.
   *
   * `highlightWholeVerse` rebuilds the verse from plain text; every partial
   * highlight is gone afterwards. The menu shows the same row of colours as
   * for a selection, where it takes nothing away — the difference is invisible
   * from outside, and nothing undoes it.
   *
   * The question is only asked when something really would be lost. A prompt
   * that always fires gets clicked away and then protects nothing.
   */
  private async highlightWholeVerseCmd(verseNumber: number, color: HighlightColor): Promise<void> {
    const countOf = () => {
      const raw = this.rawTextOf(verseNumber);
      return raw === null ? 0 : countHighlights(raw);
    };

    /*
     * Count again after confirming.
     *
     * Any amount of time can pass between the question and the write: sync can
     * change the verse while the prompt is open. Someone who confirmed „eine
     * Markierung wird ersetzt" then lost three. The wording travels along via
     * `applyToVerse` — the number in the question did not.
     *
     * If there are more afterwards, the question is asked again; if there are
     * fewer or the same, the consent still covers it.
     */
    const write = (confirmedFor: number) => {
      const jetzt = countOf();
      if (jetzt > confirmedFor) {
        void this.highlightWholeVerseCmd(verseNumber, color);
        return;
      }
      void this.writeChange(verseNumber, (verseText) =>
        highlightWholeVerse(verseText, color),
      );
    };

    const bestehende = countOf();
    if (bestehende === 0) {
      write(0);
      return;
    }

    new ConfirmModal(
      this.app,
      {
        title: `Vers ${verseNumber} ganz markieren?`,
        text:
          bestehende === 1
            ? "Der Vers trägt bereits eine Markierung. Sie wird dabei durch die " +
              "Markierung des ganzen Verses ersetzt."
            : `Der Vers trägt bereits ${bestehende} Markierungen. Sie werden dabei durch ` +
              "die Markierung des ganzen Verses ersetzt.",
        confirmLabel: "Ersetzen",
        danger: true,
      },
      () => write(bestehende),
    ).open();
  }

  private checkSelection(): void {
    const selection = this.win.getSelection();
    if (!selection || selection.isCollapsed || !selection.toString().trim()) {
      // Selection cleared: the next one may open the same menu again.
      this.lastSelection = null;
      return;
    }

    const anfang = this.plainTextPosition(selection.anchorNode, selection.anchorOffset);
    const end = this.plainTextPosition(selection.focusNode, selection.focusOffset);
    if (!anfang || !end || anfang.verseNumber !== end.verseNumber) return;

    const from = Math.min(anfang.offset, end.offset);
    const to = Math.max(anfang.offset, end.offset);
    const verseNumber = anfang.verseNumber;
    const text = selection.toString().trim();

    // If the menu is already up for exactly this selection, it stays.
    const kennung = `${verseNumber}:${from}-${to}`;
    if (kennung === this.lastSelection && isPopoverOpen()) return;
    this.lastSelection = kennung;

    void this.setActiveVerse(verseNumber);

    // Clear the selection as soon as something is chosen: otherwise the text
    // stays highlighted while the card or modal is already opening over it.
    const clearSelection = () => this.win.getSelection()?.removeAllRanges();

    this.showMenu(
      selectionMenu({
        reference: this.refFor(verseNumber),
        language: this.settings().language,
        selection: text,
        colorSelection: (color) => {
          clearSelection();
          void this.writeChange(verseNumber, (verseText) =>
            applyHighlight(verseText, from, to, color),
          );
        },
        noteFromSelection: () => {
          clearSelection();
          void this.createNote(verseNumber, text);
        },
        copyToClipboard: (zitat, message) => void this.copyToClipboard(zitat, message),
      }),
      selection.getRangeAt(0).getBoundingClientRect(),
    );
  }

  private showHighlightMenu(
    verseNumber: number,
    highlightIndex: number,
    current: HighlightColor,
    anchor: DOMRect,
  ): void {
    this.showMenu(
      highlightMenu({
        currentColor: current,
        setHighlightColor: (color) =>
          void this.writeChange(verseNumber, (verseText) =>
            recolorHighlight(verseText, highlightIndex, color),
          ),
        noteForHighlight: () => {
          const raw = this.rawTextOf(verseNumber);
          const excerpt = raw ? highlightText(raw, highlightIndex) : null;
          void this.createNote(verseNumber, excerpt ?? undefined);
        },
        removeHighlightCb: () =>
          void this.writeChange(verseNumber, (verseText) =>
            removeHighlight(verseText, highlightIndex),
          ),
      }),
      anchor,
    );
  }

  /** Shows a menu in this view's window. */
  private showMenu(entries: PopoverEntry[], anchor: DOMRect): void {
    showPopover(entries, anchor, this.contentEl.ownerDocument);
  }

  private plainTextPosition(
    knoten: Node | null,
    offset: number,
  ): { verseNumber: number; offset: number } | null {
    if (!knoten) return null;

    /*
     * Only a text node yields a character position.
     *
     * When the selection boundary sits on an element node — which browsers
     * report for a selection exactly on a segment boundary — `offset` is the
     * index among the children, not the place in the text. Read as a character
     * position that would produce a highlight somewhere nobody selected, and
     * that goes into a Bible file. Better no menu.
     */
    if (knoten.nodeType !== Node.TEXT_NODE) return null;

    const piece = knoten.parentElement?.closest<HTMLElement>("[data-plain-start]");
    const line = piece?.closest<HTMLElement>(".bsc-verse");
    if (!piece || !line || !this.bodyEl.contains(line)) return null;

    return {
      verseNumber: Number(line.dataset.verse),
      offset: Number(piece.dataset.plainStart) + offset,
    };
  }

  /** Opens the media picker for a verse. */
  private attachMedium(verseNumber: number): void {
    new MediaPickerModal(this.app, (file) => {
      void (async () => {
        await this.media.linkMedium(this.book, this.chapter, verseNumber, file);
        await this.study.refresh();
      })();
    }).open();
  }

  private async createNote(verseNumber: number, highlight?: string): Promise<void> {
    const verseText = this.plainTextOf(verseNumber);
    if (!verseText) {
      new Notice("Der Verstext konnte nicht gelesen werden.");
      return;
    }
    await createVerseNote(
      this.app,
      this.settings(),
      this.refFor(verseNumber),
      verseText,
      highlight,
    );
  }

  /**
   * Writes a highlight — into the chapter that is currently *displayed*.
   *
   * Deliberately `this.model` and not `this.book`/`this.chapter`: the user
   * highlights what they see. The model belongs to the drawn text, the two
   * fields only to the most recently requested reference.
   *
   * For the same reason the drawn verse text travels along. The change carries
   * numbers with it — plain-text positions of a selection, a highlight's
   * running index — and those hold only for exactly that wording. If the file
   * holds something else, nothing is written.
   */
  private async writeChange(
    verseNumber: number,
    change: (verseMarkdown: string) => OpResult,
  ): Promise<void> {
    const model = this.model;
    if (!model) return;

    const drawnVerseText = this.rawTextOf(verseNumber);
    if (drawnVerseText === null) {
      new Notice("Der Verstext konnte nicht gelesen werden.");
      return;
    }

    const success = await changeVerseHighlight(
      this.app,
      model.book,
      model.chapter,
      verseNumber,
      this.settings().bibleFolder,
      drawnVerseText,
      change,
    );
    // Redraw even after a refused change: then what is on screen matches what
    // is in the file again.
    await this.drawChapter({ keepPosition: true });
    void success;
  }
}
