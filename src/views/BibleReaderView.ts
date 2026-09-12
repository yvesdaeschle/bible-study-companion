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
  versMenue,
  auswahlMenue,
  markierungsMenue,
  type PopoverEntry,
} from "../core/menus";
import { ConfirmModal } from "../modals/ConfirmModal";
import { registerEditorShortcuts } from "./noteEditorKeymap";

export const BIBLE_VIEW_TYPE = "bible-reader-view";

/** Unterhalb dieser Breite wird aus zwei Spalten ein Reiterpaar. */
const SCHMAL_AB = 650;

/** Der zweite Reiter, solange kein Vers gewählt ist. */
const STUDIUM_OHNE_VERS = "Studium";

interface ReaderState {
  bookNumber: number;
  chapter: number;
  verse: number | null;
}

/**
 * Die Bibel-Ansicht.
 *
 * Links der Text, rechts „Persönliches Studium“. Wird die Spalte zu narrow,
 * werden daraus zwei Reiter — Bibeltext in einer 300-Pixel-Spalte zu lesen
 * wäre schlimmer als ein Umschalter.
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

  /** Rohtext des angezeigten Kapitels — Grundlage für Notizen und Farben. */
  private model: ChapterViewModel | null = null;
  /** Unveränderter Inhalt der Kapiteldatei. */
  private rawChapter: string | null = null;
  private narrow = false;
  /**
   * Laufende Nummer des Zeichenvorgangs.
   *
   * `drawChapter` liest die Kapiteldatei mit `await`. Zwei Sprünge short
   * hintereinander — zweimal auf ›, oder die Omnibox während das vorige
   * Kapitel noch lädt — können in umgekehrter Reihenfolge zurückkommen. Ohne
   * diesen Zähler zeichnete dann das ältere Ergebnis über das neuere: auf dem
   * Schirm stand die Kopfzeile des einen und der Text des anderen Kapitels,
   * und ein Klick auf eine Farbe schrieb in die Datei, die gar nicht zu sehen
   * war.
   */
  private drawRun = 0;
  /** Meldet den Index-Zuhörer beim Schliessen wieder ab. */
  private unsubscribe: (() => void) | null = null;
  /** Der entprellte Blick auf die Textauswahl. */
  private selectionPending: number | null = null;
  /**
   * Die Auswahl, für die das Menü zuletzt aufgegangen ist.
   *
   * Auf dem Rechner melden sich zwei Wege — `mouseup` und der entprellte
   * `selectionchange` —, und ohne diese Kennung baute der zweite das Menü
   * gleich noch einmal auf. Es sähe aus wie ein Flackern.
   */
  private lastSelection: string | null = null;
  /** Beginn der laufenden Wischgeste, solange eine läuft. */
  private swipeStart: { x: number; y: number; zeit: number } | null = null;

  constructor(
    leaf: WorkspaceLeaf,
    private settings: () => BibleStudySettings,
    private indexer: VaultVerseIndexer,
    private media: MediaIndexManager,
    /** Nimmt einen Ordner from der Erwähnungssuche aus — gereicht an StudyPane. */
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
    const buch = bookByNumber(s?.bookNumber ?? 1);
    if (buch) {
      this.book = buch;
      const kapitel = s?.chapter ?? 1;
      this.chapter = kapitel >= 1 && kapitel <= buch.chapters ? kapitel : 1;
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
    // Als Kind angemeldet: dann räumt Obsidian die Komponenten ab, die beim
    // Rendern der Notizvorschauen entstehen.
    this.addChild(this.study);

    // Tastenkürzel für den Notiz-Editor in der Scope der Ansicht registrieren,
    // damit Obsidian sie nicht global abfängt. Welche Taste was tut, steht in
    // views/noteEditorKeymap.ts — dieselbe Liste, die auch der Studienbereich
    // und der Zuhörer am Fenster benutzen.
    if (this.scope && typeof this.scope.register === "function") {
      registerEditorShortcuts(
        this.scope,
        () => this.study ?? null,
        () => this.study?.isEditorActive() ?? false,
      );
    }

    // Menü 2 hängt am Loslassen der Maus: erst dann steht die Auswahl fest.
    this.registerDomEvent(this.bodyEl, "mouseup", () => {
      this.win.setTimeout(() => this.checkSelection(), 0);
    });

    /*
     * Auf dem Telefon gibt es kein `mouseup`, das eine Auswahl beendet.
     *
     * Markiert wird dort mit langem Druck und dann an zwei Griffen gezogen;
     * die Griffe sind Sache des Betriebssystems, und das Loslassen erreicht
     * die Seite nicht als Mausereignis. Gemeldet wird ausschliesslich
     * `selectionchange` am Dokument. Ohne diesen Zuhörer erschien das
     * Auswahlmenü auf Mobilgeräten nie — Markieren aus der Auswahl heraus,
     * „Notiz aus Auswahl“ und „Mit Quellenangabe kopieren“ waren dort
     * unerreichbar.
     *
     * Entprellt, weil `selectionchange` beim Ziehen im Dauerfeuer kommt: das
     * Menü soll aufgehen, wenn die Auswahl steht, nicht bei jedem Pixel.
     */
    this.registerDomEvent(this.contentEl.ownerDocument, "selectionchange", () => {
      if (this.selectionPending !== null) this.win.clearTimeout(this.selectionPending);
      this.selectionPending = this.win.setTimeout(() => {
        this.selectionPending = null;
        this.checkSelection();
      }, 300);
    });

    /*
     * Blättern mit dem Daumen.
     *
     * Nach left wischen heisst vorwärts, nach rechts zurück. Die Pfeile in
     * der Kopfzeile sind auf dem Telefon der einzige Weg zum nächsten Kapitel
     * und liegen ganz top — einhändig kommt man dort nicht hin, ohne das
     * Gerät umzugreifen.
     *
     * `passive: true` bei allen dreien: die Geste wird nur gelesen, nie
     * abgebrochen. Ein nicht-passiver Zuhörer auf `touchstart` lässt das
     * Scrollen auf jedem Telefon spürbar haken.
     */
    this.registerDomEvent(
      this.bodyEl,
      "touchstart",
      (event: TouchEvent) => {
        // Mehrere Finger heissen Zoomen.
        if (event.touches.length !== 1) {
          this.swipeStart = null;
          return;
        }
        const finger = event.touches[0];
        // Am Rand zieht Obsidian seine Seitenleisten auf; die Geste gehört ihm.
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

        // Wer Text highlighted hat, wollte markieren und nicht blättern — und
        // das Auswahlmenü steht womöglich schon offen.
        const selection = this.win.getSelection();
        if (selection && !selection.isCollapsed && selection.toString().trim()) return;
        if (isPopoverOpen()) return;

        const finger = event.changedTouches[0];
        const richtung = readSwipe({
          dx: finger.clientX - start.x,
          dy: finger.clientY - start.y,
          dauerMs: Date.now() - start.zeit,
        });
        if (!richtung) return;

        const target =
          richtung === "vor"
            ? nextChapter(this.book, this.chapter)
            : previousChapter(this.book, this.chapter);
        // Am Anfang from 1. Mose und am Ende der Offenbarung ist Schluss.
        if (target) void this.gotoPosition(target.book, target.chapter, null);
      },
      { passive: true },
    );

    // Ein Anruf, ein Wechsel der App: die Geste gilt nicht als beendet.
    this.registerDomEvent(
      this.bodyEl,
      "touchcancel",
      () => {
        this.swipeStart = null;
      },
      { passive: true },
    );

    // Ändert sich der Index im Hintergrund, ziehen Abzeichen und Karten nach.
    this.unsubscribe = this.indexer.onUpdate(() => {
      this.refreshBadges();
      void this.study.refresh();
    });

    /*
     * Ändert sich die angezeigte Kapiteldatei, wird sie updated gezeichnet.
     *
     * Der Indexer taugt dafür nicht: er überspringt den Bibelordner
     * ausdrücklich. Ohne diesen Zuhörer stand in einer zweiten Bibel-Ansicht
     * — oder neben einem offenen Editorfenster, oder hinter einer laufenden
     * Synchronisation — beliebig lange ein veralteter Text, und die
     * Positionen und Markierungsnummern darin zeigten auf etwas, das es
     * nicht mehr gab. `applyToVerse` fängt das inzwischen ab; hier wird
     * dafür gesorgt, dass es gar nicht erst dazu kommt.
     */
    this.registerEvent(
      this.app.vault.on("modify", (file) => {
        if (!(file instanceof TFile)) return;
        if (!this.isDisplayedChapterFile(file.path)) return;
        // Das offene Menü gehört zu Text, den es so nicht mehr gibt.
        hidePopover();
        void this.drawChapter({ behaltePosition: true });
      }),
    );

    // Obsidian ruft onResize erst bei einer echten Grössenänderung. Der
    // Standard-Öffnungsort ist die rechte Seitenleiste — dort ist die Ansicht
    // from Anfang an narrow, und ohne diesen Anstoss bliebe sie to zum ersten
    // Ziehen am Rand im Zweispaltenlayout.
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
   * Das Fenster, in dem diese Ansicht steht.
   *
   * Nicht zwangsläufig das Hauptfenster: Obsidian lässt sich in ein eigenes
   * ausklappen. Auswahl, Zeitgeber und Bildwiederholung gehören dann dorthin
   * — `window.getSelection()` des Hauptfensters liefert sonst nichts, und die
   * Textauswahl im ausgeklappten Fenster öffnete kein Menü.
   */
  private get win(): Window {
    return this.contentEl.ownerDocument.defaultView ?? window;
  }

  /** Obsidians eigener Haken — verlässlicher als ein ResizeObserver. */
  override onResize(): void {
    const narrow = this.contentEl.clientWidth < SCHMAL_AB;
    if (narrow === this.narrow) return;
    this.narrow = narrow;
    this.contentEl.toggleClass("is-narrow", narrow);
    if (!narrow) this.setPane("bible");
  }

  // ---------------------------------------------------------------- Navigation

  private buildNav(leiste: HTMLElement): void {
    const back = leiste.createEl("button", {
      cls: "bsc-nav-arrow",
      attr: { "aria-label": "Vorheriges Kapitel" },
    });
    setIcon(back, "chevron-left");
    back.onclick = () => {
      const target = previousChapter(this.book, this.chapter);
      if (target) void this.gotoPosition(target.book, target.chapter, null);
    };

    const titel = leiste.createEl("button", {
      cls: "bsc-nav-title",
      attr: { "aria-label": "Buch und Kapitel wählen" },
    });
    this.titleTextEl = titel.createSpan();
    setIcon(titel.createSpan({ cls: "bsc-nav-chevron" }), "chevron-down");
    titel.onclick = () => this.openBookPicker();

    const vor = leiste.createEl("button", {
      cls: "bsc-nav-arrow",
      attr: { "aria-label": "Nächstes Kapitel" },
    });
    setIcon(vor, "chevron-right");
    vor.onclick = () => {
      const target = nextChapter(this.book, this.chapter);
      if (target) void this.gotoPosition(target.book, target.chapter, null);
    };

    const omniHuelle = leiste.createDiv({ cls: "bsc-omnibox" });
    setIcon(omniHuelle.createSpan({ cls: "bsc-omnibox-icon" }), "search");
    this.omniEl = omniHuelle.createEl("input", {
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

  private buildTabs(leiste: HTMLElement): void {
    const bibel = leiste.createEl("button", { cls: "bsc-tab is-active" });
    setIcon(bibel.createSpan({ cls: "bsc-tab-icon" }), "book-open");
    bibel.createSpan({ text: "Bibel" });
    bibel.onclick = () => this.setPane("bible");

    this.studyTabEl = leiste.createEl("button", {
      cls: "bsc-tab",
    });
    this.refreshStudyTab();
    this.studyTabEl.onclick = () => this.setPane("study");
  }

  private setPane(pane: "bible" | "study"): void {
    this.splitEl.dataset.pane = pane;
    for (const reiter of Array.from(this.contentEl.querySelectorAll<HTMLElement>(".bsc-tab"))) {
      reiter.toggleClass("is-active", reiter === this.studyTabEl ? pane === "study" : pane === "bible");
    }
  }

  private openBookPicker(): void {
    new BookPickerModal(this.app, this.book, this.chapter, (buch, kapitel, vers) => {
      void this.gotoPosition(buch, kapitel, vers);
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

  /** Zeichnet nur den Studienbereich updated. */
  async refreshStudy(): Promise<void> {
    await this.study?.refresh();
  }

  // ------------------------------------------------------------------ Anzeige

  private async drawChapter(optionen: { behaltePosition?: boolean } = {}): Promise<void> {
    if (!this.bodyEl) return;

    const run = ++this.drawRun;
    // Buch und Kapitel werden festgehalten: `this.book` kann sich während des
    // Lesens ändern, das gelesene Markdown gehört aber zu diesen beiden.
    const buch = this.book;
    const kapitel = this.chapter;

    const settings = this.settings();
    this.titleTextEl.setText(`${buch.name} ${kapitel}`);

    const markdown = await readChapter(this.app, buch, kapitel, settings.bibleFolder);

    // Inzwischen wurde ein neuerer Vorgang gestartet — dieses Ergebnis ist previous.
    if (run !== this.drawRun) return;

    const warGescrollt = this.bodyEl.scrollTop > 0;
    const vorherigeLeseposition = this.bodyEl.scrollTop;
    this.bodyEl.empty();

    this.rawChapter = markdown;

    if (markdown === null) {
      this.model = null;
      this.showMissing(chapterPath(buch, kapitel, settings.bibleFolder));
      await this.study.setVerse(buch, kapitel, null);
      return;
    }

    this.model = buildChapterViewModel(buch, kapitel, markdown);
    this.drawModel(this.model);
    await this.study.setVerse(buch, kapitel, this.activeVerse);

    // Once more here: `setVerse` reads notes and media, and in that gap a newer
    // pass may already have drawn a different chapter. Text and model then
    // belong to it — only the reading position below would still come from
    // this run, and would scroll inside someone else's chapter.
    if (run !== this.drawRun) return;

    this.refreshStudyTab();

    // Wird nur updated gezeichnet, weil sich die Datei geändert hat, soll die
    // Ansicht dort stehen bleiben, wo gelesen wurde — nicht an den Anfang
    // springen und nicht den aktiven Vers in die Mitte ziehen.
    if (optionen.behaltePosition) this.bodyEl.scrollTop = vorherigeLeseposition;
    else if (this.activeVerse !== null) this.scrollToVerse(this.activeVerse, warGescrollt);
    else this.bodyEl.scrollTop = 0;
  }

  private drawModel(model: ChapterViewModel): void {
    const kapitel = this.bodyEl.createDiv({ cls: "bsc-chapter" });

    kapitel.createEl("h1", { cls: "bsc-chapter-title", text: model.title });
    const unterzeile = kapitel.createDiv({ cls: "bsc-chapter-sub" });
    unterzeile.createSpan({
      cls: "bsc-badge",
      text: translationLabel(this.settings().language),
    });
    unterzeile.createSpan({ text: `${model.testamentLabel} · ${model.categoryLabel}` });

    if (model.verses.length === 0) {
      kapitel.createDiv({
        cls: "bsc-leer",
        text: "In dieser Datei wurden keine Verse gefunden. Erwartet wird je Vers eine Zeile „###### <Nummer>“.",
      });
      return;
    }

    for (const vers of model.verses) this.drawVerse(kapitel, vers);
  }

  private drawVerse(kapitel: HTMLElement, vers: VerseVM): void {
    const line = kapitel.createDiv({
      cls: "bsc-verse",
      attr: { "data-verse": String(vers.number) },
    });
    if (vers.number === this.activeVerse) line.addClass("is-active");

    const nummernSpalte = line.createDiv({ cls: "bsc-verse-num-col" });
    const num = nummernSpalte.createEl("button", {
      cls: "bsc-verse-num",
      text: String(vers.number),
      attr: { "aria-label": `Vers ${vers.number} — Menü öffnen` },
    });
    num.onclick = (event) => {
      event.stopPropagation();
      void this.setActiveVerse(vers.number);
      this.showVerseMenu(vers.number, num.getBoundingClientRect());
    };

    this.buildBadge(nummernSpalte, vers.number);

    const text = line.createDiv({ cls: "bsc-verse-text" });
    for (const piece of vers.segments) {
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
        void this.setActiveVerse(vers.number);
        this.showHighlightMenu(
          vers.number,
          piece.highlightIndex,
          piece.color as HighlightColor,
          span.getBoundingClientRect(),
        );
      };
    }

    line.addEventListener("click", () => {
      const selection = this.win.getSelection();
      if (selection && !selection.isCollapsed && selection.toString().trim()) return;
      void this.setActiveVerse(vers.number);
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
   * Beschriftung des zweiten Reiters.
   *
   * Kurz gehalten: der Reiter teilt sich die Breite mit „Bibel“, und
   * „V. 2 (Persönliches Studium)“ passte dort nie hinein — es wurde
   * abgeschnitten und war damit weder short noch vollständig. Welcher Vers
   * gemeint ist, ist die Auskunft, auf die es ankommt.
   */
  private refreshStudyTab(): void {
    if (!this.studyTabEl) return;
    this.studyTabEl.empty();
    setIcon(this.studyTabEl.createSpan({ cls: "bsc-tab-icon" }), "gem");
    this.studyTabEl.createSpan({
      text: this.activeVerse === null ? STUDIUM_OHNE_VERS : `Vers ${this.activeVerse}`,
    });
  }

  /**
   * Das Abzeichen mit der Zahl verknüpfter Notizen — oder nichts.
   *
   * Eine Stelle, nicht zwei: Derselbe Knopf entstand einmal beim Zeichnen des
   * Verses und ein zweites Mal beim Nachziehen nach einer Index-Änderung. Die
   * beiden Fassungen waren schon auseinandergelaufen (die eine setzte ein
   * `data-badge`, die andere nicht), und die nächste Änderung hätte dieselbe
   * Wahl noch einmal getroffen.
   *
   * Das Abzeichen sitzt unter der Nummer, nicht daneben: die Spalte hat feste
   * Breite, damit die Lesekante from Vers zu Vers nicht flattert.
   */
  private buildBadge(column: HTMLElement, verseNumber: number): void {
    const count = this.indexer.countFor(this.book, this.chapter, verseNumber);
    if (count === 0) return;

    const abzeichen = column.createEl("button", {
      cls: "bsc-verse-badge",
      attr: { "aria-label": `${count} verknüpfte Notiz${count > 1 ? "en" : ""} anzeigen` },
    });
    setIcon(abzeichen.createSpan(), "notebook-pen");
    abzeichen.createSpan({ text: String(count) });
    abzeichen.onclick = (event) => {
      event.stopPropagation();
      void this.setActiveVerse(verseNumber);
      if (this.narrow) this.setPane("study");
    };
  }

  /** Zeichnet nur die Abzeichen updated, ohne das ganze Kapitel anzufassen. */
  private refreshBadges(): void {
    if (!this.model) return;
    for (const vers of this.model.verses) {
      const line = this.bodyEl.querySelector<HTMLElement>(
        `.bsc-verse[data-verse="${vers.number}"]`,
      );
      const column = line?.querySelector<HTMLElement>(".bsc-verse-num-col");
      if (!column) continue;

      column.querySelector(".bsc-verse-badge")?.remove();
      this.buildBadge(column, vers.number);
    }
  }

  private scrollToVerse(num: number, ohneHervorhebung = false): void {
    const target = this.bodyEl.querySelector<HTMLElement>(`.bsc-verse[data-verse="${num}"]`);
    if (!target) return;
    this.win.requestAnimationFrame(() => {
      const abstand = target.getBoundingClientRect().top - this.bodyEl.getBoundingClientRect().top;
      this.bodyEl.scrollTop += abstand - this.bodyEl.clientHeight / 2 + target.offsetHeight / 2;
      if (ohneHervorhebung) return;
      target.addClass("is-pulsing");
      this.win.setTimeout(() => target.removeClass("is-pulsing"), 1600);
    });
  }

  // ------------------------------------------------------------ Verstexte

  private plainTextOf(verse: number): string | null {
    return this.model?.verses.find((v) => v.number === verse)?.plainText ?? null;
  }

  /**
   * Verstext samt Auszeichnung, so wie er in der Datei steht.
   *
   * Aus den Segmenten liesse er sich nicht verlustfrei zusammensetzen — das
   * Farbemoji ist dort schon abgetrennt, jede Markierung käme als gelb
   * zurück. Deshalb wird der Ausschnitt aus dem Kapiteltext genommen.
   */
  private rawTextOf(verse: number): string | null {
    const vers = this.model?.verses.find((v) => v.number === verse);
    if (!vers || this.rawChapter === null) return null;
    return this.rawChapter.slice(vers.textStart, vers.textEnd);
  }

  /**
   * Gehört dieser Pfad zu dem Kapitel, das gerade auf dem Schirm steht?
   *
   * Verglichen wird gegen `this.model` und nicht gegen `this.book`: das
   * Modell gehört zum gezeichneten Text, die beiden Felder nur zur zuletzt
   * angeforderten Stelle. Beide Seiten werden nach NFC vereinheitlicht —
   * unter macOS steht der Umlaut auf der Platte zerlegt.
   */
  private isDisplayedChapterFile(path: string): boolean {
    const model = this.model;
    if (!model) return false;
    const expected = chapterPath(model.book, model.chapter, this.settings().bibleFolder);
    return normalizePath(path) === normalizePath(expected);
  }

  /**
   * Legt Text in die Zwischenablage und meldet erst danach Vollzug.
   *
   * Vorher stand die Meldung „Kopiert“ unabhängig davon, ob es geklappt hat:
   * das Versprechen from `clipboard.writeText` wurde weggeworfen. Schlägt es
   * fehl — verweigerte Berechtigung, kein sicherer Kontext —, hatte der
   * Nutzer die Bestätigung und nichts in der Zwischenablage.
   */
  private async copyToClipboard(text: string, meldung: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      new Notice(meldung);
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
      versMenue({
        reference: this.refFor(verseNumber),
        language: this.settings().language,
        notizAnlegen: () => void this.createNote(verseNumber),
        mediumAnhaengen: () => {
          void this.setActiveVerse(verseNumber);
          this.attachMedium(verseNumber);
        },
        openExternal: (url) => openExternal(this.win, url),
        copyToClipboard: (text, meldung) => void this.copyToClipboard(text, meldung),
        faerbeVers: (color) => void this.markiereGanzenVers(verseNumber, color),
      }),
      anchor,
    );
  }

  /**
   * Markiert den ganzen Vers — und fragt before, wenn dabei etwas wegfiele.
   *
   * `highlightWholeVerse` baut den Vers aus reinem Text updated auf; sämtliche
   * Teilmarkierungen sind danach fort. Im Menü steht dieselbe Farbreihe wie
   * bei der Auswahl, wo sie nichts wegnimmt — der Unterschied ist from aussen
   * nicht zu sehen, und rückgängig macht ihn nichts.
   *
   * Gefragt wird nur, wenn tatsächlich etwas verloren ginge. Eine Rückfrage,
   * die immer kommt, wird weggeklickt und schützt dann nichts mehr.
   */
  private async markiereGanzenVers(verseNumber: number, color: HighlightColor): Promise<void> {
    const zaehle = () => {
      const raw = this.rawTextOf(verseNumber);
      return raw === null ? 0 : countHighlights(raw);
    };

    /*
     * Nach dem Bestätigen noch einmal nachzählen.
     *
     * Zwischen der Frage und dem Schreiben liegt beliebig viel Zeit: die
     * Synchronisation kann den Vers ändern, während die Rückfrage offensteht.
     * Wer „eine Markierung wird ersetzt" bestätigt hatte, verlor dann drei.
     * Der Wortlaut reist über `applyToVerse` mit — die Zahl in der Frage tat
     * es nicht.
     *
     * Sind es danach mehr, wird noch einmal gefragt; sind es weniger oder
     * gleich viele, ist die Zustimmung gedeckt.
     */
    const schreiben = (bestaetigtFuer: number) => {
      const jetzt = zaehle();
      if (jetzt > bestaetigtFuer) {
        void this.markiereGanzenVers(verseNumber, color);
        return;
      }
      void this.writeChange(verseNumber, (verseText) =>
        highlightWholeVerse(verseText, color),
      );
    };

    const bestehende = zaehle();
    if (bestehende === 0) {
      schreiben(0);
      return;
    }

    new ConfirmModal(
      this.app,
      {
        titel: `Vers ${verseNumber} ganz markieren?`,
        text:
          bestehende === 1
            ? "Der Vers trägt bereits eine Markierung. Sie wird dabei durch die " +
              "Markierung des ganzen Verses ersetzt."
            : `Der Vers trägt bereits ${bestehende} Markierungen. Sie werden dabei durch ` +
              "die Markierung des ganzen Verses ersetzt.",
        bestaetigen: "Ersetzen",
        gefaehrlich: true,
      },
      () => schreiben(bestehende),
    ).open();
  }

  private checkSelection(): void {
    const selection = this.win.getSelection();
    if (!selection || selection.isCollapsed || !selection.toString().trim()) {
      // Aufgehobene Auswahl: die nächste darf dasselbe Menü wieder öffnen.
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

    // Steht das Menü schon für genau diese Auswahl, bleibt es stehen.
    const kennung = `${verseNumber}:${from}-${to}`;
    if (kennung === this.lastSelection && isPopoverOpen()) return;
    this.lastSelection = kennung;

    void this.setActiveVerse(verseNumber);

    // Die Auswahl aufheben, sobald etwas gewählt ist: sonst bliebe der Text
    // hervorgehoben, während sich darüber schon die Karte oder das Modal öffnet.
    const auswahlAufheben = () => this.win.getSelection()?.removeAllRanges();

    this.showMenu(
      auswahlMenue({
        reference: this.refFor(verseNumber),
        language: this.settings().language,
        selection: text,
        faerbeAuswahl: (color) => {
          auswahlAufheben();
          void this.writeChange(verseNumber, (verseText) =>
            applyHighlight(verseText, from, to, color),
          );
        },
        notizAusAuswahl: () => {
          auswahlAufheben();
          void this.createNote(verseNumber, text);
        },
        copyToClipboard: (zitat, meldung) => void this.copyToClipboard(zitat, meldung),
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
      markierungsMenue({
        aktuelleFarbe: current,
        faerbeMarkierung: (color) =>
          void this.writeChange(verseNumber, (verseText) =>
            recolorHighlight(verseText, highlightIndex, color),
          ),
        notizZurMarkierung: () => {
          const raw = this.rawTextOf(verseNumber);
          const excerpt = raw ? highlightText(raw, highlightIndex) : null;
          void this.createNote(verseNumber, excerpt ?? undefined);
        },
        entferneMarkierung: () =>
          void this.writeChange(verseNumber, (verseText) =>
            removeHighlight(verseText, highlightIndex),
          ),
      }),
      anchor,
    );
  }

  /** Zeigt ein Menü im Fenster dieser Ansicht. */
  private showMenu(eintraege: PopoverEntry[], anchor: DOMRect): void {
    showPopover(eintraege, anchor, this.contentEl.ownerDocument);
  }

  private plainTextPosition(
    knoten: Node | null,
    offset: number,
  ): { verseNumber: number; offset: number } | null {
    if (!knoten) return null;

    /*
     * Nur ein Textknoten liefert eine Zeichenposition.
     *
     * Steht der Auswahlrand auf einem Elementknoten — was Browser bei einer
     * Auswahl genau an einer Segmentgrenze melden —, ist `offset` der Index
     * unter den Kindern, nicht die Stelle im Text. Als Zeichenposition
     * gelesen ergäbe das eine Markierung an einer Stelle, die niemand
     * ausgewählt hat, und die geht in die Bibeldatei. Lieber kein Menü.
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

  /** Öffnet die Medienauswahl für einen Vers. */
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
   * Schreibt eine Markierung — in das Kapitel, das gerade *angezeigt* wird.
   *
   * Bewusst `this.model` und nicht `this.book`/`this.chapter`: Der Nutzer
   * highlighted, was er sieht. Das Modell gehört zum gezeichneten Text, die
   * beiden Felder nur zur zuletzt angeforderten Stelle.
   *
   * Aus demselben Grund geht der gezeichnete Verstext mit auf die Reise. Die
   * Änderung trägt Zahlen mit sich — Klartextpositionen einer Auswahl, die
   * laufende Nummer einer Markierung —, und die gelten nur für genau diesen
   * Wortlaut. Steht in der Datei etwas anderes, wird nicht written.
   */
  private async writeChange(
    verseNumber: number,
    aenderung: (verseMarkdown: string) => OpResult,
  ): Promise<void> {
    const model = this.model;
    if (!model) return;

    const gezeichneterVerstext = this.rawTextOf(verseNumber);
    if (gezeichneterVerstext === null) {
      new Notice("Der Verstext konnte nicht gelesen werden.");
      return;
    }

    const success = await changeVerseHighlight(
      this.app,
      model.book,
      model.chapter,
      verseNumber,
      this.settings().bibleFolder,
      gezeichneterVerstext,
      aenderung,
    );
    // Auch nach einer abgelehnten Änderung updated zeichnen: dann steht wieder
    // das auf dem Schirm, was in der Datei steht.
    await this.drawChapter({ behaltePosition: true });
    void success;
  }
}
