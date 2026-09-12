import { ItemView, Notice, Scope, TFile, WorkspaceLeaf, setIcon } from "obsidian";
import type { BibleBook, HighlightColor, ScriptureRef } from "../core/types";
import type { BibleStudySettings } from "../core/settings";
import { BIBLE_BOOKS, bookByNumber } from "../data/bibleBooks";
import { parseReference } from "../core/referenceParser";
import { nextChapter, previousChapter } from "../core/navigation";
import { deuteSwipe, amRand } from "../core/swipe";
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
import { oeffneExtern } from "../render/scriptureCard";
import {
  versMenue,
  auswahlMenue,
  markierungsMenue,
  type PopoverEntry,
} from "../core/menus";
import { ConfirmModal } from "../modals/ConfirmModal";
import { registriereEditorKuerzel } from "./noteEditorKeymap";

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
 * Links der Text, rechts „Persönliches Studium“. Wird die Spalte zu schmal,
 * werden daraus zwei Reiter — Bibeltext in einer 300-Pixel-Spalte zu lesen
 * wäre schlimmer als ein Umschalter.
 */
export class BibleReaderView extends ItemView {
  private book: BibleBook = BIBLE_BOOKS[0];
  private chapter = 1;
  private activeVerse: number | null = null;

  private titelTextEl!: HTMLElement;
  private omniEl!: HTMLInputElement;
  private inhaltEl!: HTMLElement;
  private koerperEl!: HTMLElement;
  private studienReiterEl!: HTMLElement;
  private studium!: StudyPane;

  /** Rohtext des angezeigten Kapitels — Grundlage für Notizen und Farben. */
  private modell: ChapterViewModel | null = null;
  /** Unveränderter Inhalt der Kapiteldatei. */
  private rohesKapitel: string | null = null;
  private schmal = false;
  /**
   * Laufende Nummer des Zeichenvorgangs.
   *
   * `zeichneKapitel` liest die Kapiteldatei mit `await`. Zwei Sprünge kurz
   * hintereinander — zweimal auf ›, oder die Omnibox während das vorige
   * Kapitel noch lädt — können in umgekehrter Reihenfolge zurückkommen. Ohne
   * diesen Zähler zeichnete dann das ältere Ergebnis über das neuere: auf dem
   * Schirm stand die Kopfzeile des einen und der Text des anderen Kapitels,
   * und ein Klick auf eine Farbe schrieb in die Datei, die gar nicht zu sehen
   * war.
   */
  private zeichenLauf = 0;
  /** Meldet den Index-Zuhörer beim Schliessen wieder ab. */
  private abmelden: (() => void) | null = null;
  /** Der entprellte Blick auf die Textauswahl. */
  private auswahlWartet: number | null = null;
  /**
   * Die Auswahl, für die das Menü zuletzt aufgegangen ist.
   *
   * Auf dem Rechner melden sich zwei Wege — `mouseup` und der entprellte
   * `selectionchange` —, und ohne diese Kennung baute der zweite das Menü
   * gleich noch einmal auf. Es sähe aus wie ein Flackern.
   */
  private zuletzteAuswahl: string | null = null;
  /** Beginn der laufenden Wischgeste, solange eine läuft. */
  private wischStart: { x: number; y: number; zeit: number } | null = null;

  constructor(
    leaf: WorkspaceLeaf,
    private einstellungen: () => BibleStudySettings,
    private indexer: VaultVerseIndexer,
    private medien: MediaIndexManager,
    /** Nimmt einen Ordner von der Erwähnungssuche aus — gereicht an StudyPane. */
    private ordnerAusnehmen: (ordner: string) => Promise<void>,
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
    await this.zeichneKapitel();
  }

  override async onOpen(): Promise<void> {
    const wurzel = this.contentEl;
    wurzel.empty();
    wurzel.addClass("bsc-reader");

    this.baueNavigation(wurzel.createDiv({ cls: "bsc-nav" }));
    this.baueReiter(wurzel.createDiv({ cls: "bsc-tabs" }));

    this.koerperEl = wurzel.createDiv({ cls: "bsc-split" });
    this.koerperEl.dataset.pane = "bible";
    this.inhaltEl = this.koerperEl.createDiv({ cls: "bsc-body" });

    this.studium = new StudyPane(
      this.app,
      this.koerperEl,
      this.einstellungen,
      this.indexer,
      (verse) => this.klartextVon(verse),
      (verse) => this.rohtextVon(verse),
      this.medien,
      this.ordnerAusnehmen,
    );
    // Als Kind angemeldet: dann räumt Obsidian die Komponenten ab, die beim
    // Rendern der Notizvorschauen entstehen.
    this.addChild(this.studium);

    // Tastenkürzel für den Notiz-Editor in der Scope der Ansicht registrieren,
    // damit Obsidian sie nicht global abfängt. Welche Taste was tut, steht in
    // views/noteEditorKeymap.ts — dieselbe Liste, die auch der Studienbereich
    // und der Zuhörer am Fenster benutzen.
    if (this.scope && typeof this.scope.register === "function") {
      registriereEditorKuerzel(
        this.scope,
        () => this.studium ?? null,
        () => this.studium?.istEditorAktiv() ?? false,
      );
    }

    // Menü 2 hängt am Loslassen der Maus: erst dann steht die Auswahl fest.
    this.registerDomEvent(this.inhaltEl, "mouseup", () => {
      this.fenster.setTimeout(() => this.pruefeAuswahl(), 0);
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
      if (this.auswahlWartet !== null) this.fenster.clearTimeout(this.auswahlWartet);
      this.auswahlWartet = this.fenster.setTimeout(() => {
        this.auswahlWartet = null;
        this.pruefeAuswahl();
      }, 300);
    });

    /*
     * Blättern mit dem Daumen.
     *
     * Nach links wischen heisst vorwärts, nach rechts zurück. Die Pfeile in
     * der Kopfzeile sind auf dem Telefon der einzige Weg zum nächsten Kapitel
     * und liegen ganz oben — einhändig kommt man dort nicht hin, ohne das
     * Gerät umzugreifen.
     *
     * `passive: true` bei allen dreien: die Geste wird nur gelesen, nie
     * abgebrochen. Ein nicht-passiver Zuhörer auf `touchstart` lässt das
     * Scrollen auf jedem Telefon spürbar haken.
     */
    this.registerDomEvent(
      this.inhaltEl,
      "touchstart",
      (ereignis: TouchEvent) => {
        // Mehrere Finger heissen Zoomen.
        if (ereignis.touches.length !== 1) {
          this.wischStart = null;
          return;
        }
        const finger = ereignis.touches[0];
        // Am Rand zieht Obsidian seine Seitenleisten auf; die Geste gehört ihm.
        if (amRand(finger.clientX, this.fenster.innerWidth)) {
          this.wischStart = null;
          return;
        }
        this.wischStart = { x: finger.clientX, y: finger.clientY, zeit: Date.now() };
      },
      { passive: true },
    );

    this.registerDomEvent(
      this.inhaltEl,
      "touchend",
      (ereignis: TouchEvent) => {
        const start = this.wischStart;
        this.wischStart = null;
        if (!start || ereignis.changedTouches.length !== 1) return;

        // Wer Text markiert hat, wollte markieren und nicht blättern — und
        // das Auswahlmenü steht womöglich schon offen.
        const auswahl = this.fenster.getSelection();
        if (auswahl && !auswahl.isCollapsed && auswahl.toString().trim()) return;
        if (isPopoverOpen()) return;

        const finger = ereignis.changedTouches[0];
        const richtung = deuteSwipe({
          dx: finger.clientX - start.x,
          dy: finger.clientY - start.y,
          dauerMs: Date.now() - start.zeit,
        });
        if (!richtung) return;

        const ziel =
          richtung === "vor"
            ? nextChapter(this.book, this.chapter)
            : previousChapter(this.book, this.chapter);
        // Am Anfang von 1. Mose und am Ende der Offenbarung ist Schluss.
        if (ziel) void this.gotoPosition(ziel.book, ziel.chapter, null);
      },
      { passive: true },
    );

    // Ein Anruf, ein Wechsel der App: die Geste gilt nicht als beendet.
    this.registerDomEvent(
      this.inhaltEl,
      "touchcancel",
      () => {
        this.wischStart = null;
      },
      { passive: true },
    );

    // Ändert sich der Index im Hintergrund, ziehen Abzeichen und Karten nach.
    this.abmelden = this.indexer.onUpdate(() => {
      this.aktualisiereAbzeichen();
      void this.studium.refresh();
    });

    /*
     * Ändert sich die angezeigte Kapiteldatei, wird sie neu gezeichnet.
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
      this.app.vault.on("modify", (datei) => {
        if (!(datei instanceof TFile)) return;
        if (!this.istAngezeigteKapiteldatei(datei.path)) return;
        // Das offene Menü gehört zu Text, den es so nicht mehr gibt.
        hidePopover();
        void this.zeichneKapitel({ behaltePosition: true });
      }),
    );

    // Obsidian ruft onResize erst bei einer echten Grössenänderung. Der
    // Standard-Öffnungsort ist die rechte Seitenleiste — dort ist die Ansicht
    // von Anfang an schmal, und ohne diesen Anstoss bliebe sie bis zum ersten
    // Ziehen am Rand im Zweispaltenlayout.
    this.onResize();

    await this.zeichneKapitel();
  }

  override async onClose(): Promise<void> {
    if (this.auswahlWartet !== null) this.fenster.clearTimeout(this.auswahlWartet);
    this.auswahlWartet = null;
    hidePopover();
    this.abmelden?.();
    this.abmelden = null;
    await this.studium?.dispose();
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
  private get fenster(): Window {
    return this.contentEl.ownerDocument.defaultView ?? window;
  }

  /** Obsidians eigener Haken — verlässlicher als ein ResizeObserver. */
  override onResize(): void {
    const schmal = this.contentEl.clientWidth < SCHMAL_AB;
    if (schmal === this.schmal) return;
    this.schmal = schmal;
    this.contentEl.toggleClass("is-narrow", schmal);
    if (!schmal) this.setzePane("bible");
  }

  // ---------------------------------------------------------------- Navigation

  private baueNavigation(leiste: HTMLElement): void {
    const zurueck = leiste.createEl("button", {
      cls: "bsc-nav-arrow",
      attr: { "aria-label": "Vorheriges Kapitel" },
    });
    setIcon(zurueck, "chevron-left");
    zurueck.onclick = () => {
      const ziel = previousChapter(this.book, this.chapter);
      if (ziel) void this.gotoPosition(ziel.book, ziel.chapter, null);
    };

    const titel = leiste.createEl("button", {
      cls: "bsc-nav-title",
      attr: { "aria-label": "Buch und Kapitel wählen" },
    });
    this.titelTextEl = titel.createSpan();
    setIcon(titel.createSpan({ cls: "bsc-nav-chevron" }), "chevron-down");
    titel.onclick = () => this.oeffneAuswahl();

    const vor = leiste.createEl("button", {
      cls: "bsc-nav-arrow",
      attr: { "aria-label": "Nächstes Kapitel" },
    });
    setIcon(vor, "chevron-right");
    vor.onclick = () => {
      const ziel = nextChapter(this.book, this.chapter);
      if (ziel) void this.gotoPosition(ziel.book, ziel.chapter, null);
    };

    const omniHuelle = leiste.createDiv({ cls: "bsc-omnibox" });
    setIcon(omniHuelle.createSpan({ cls: "bsc-omnibox-icon" }), "search");
    this.omniEl = omniHuelle.createEl("input", {
      attr: {
        type: "text",
        placeholder: "Sprung zu Vers …  z. B. 1Mo 49:14 · gen 1:3 · mt 24:14",
      },
    });
    this.omniEl.addEventListener("keydown", (ereignis) => {
      if (ereignis.key === "Escape") {
        this.omniEl.blur();
        return;
      }
      if (ereignis.key !== "Enter") return;
      const stelle = parseReference(this.omniEl.value);
      if (!stelle) {
        new Notice(`„${this.omniEl.value}“ ist keine erkennbare Bibelstelle.`);
        return;
      }
      void this.gotoPosition(stelle.book, stelle.chapter, stelle.startVerse);
      this.omniEl.value = "";
      this.omniEl.blur();
    });
  }

  private baueReiter(leiste: HTMLElement): void {
    const bibel = leiste.createEl("button", { cls: "bsc-tab is-active" });
    setIcon(bibel.createSpan({ cls: "bsc-tab-icon" }), "book-open");
    bibel.createSpan({ text: "Bibel" });
    bibel.onclick = () => this.setzePane("bible");

    this.studienReiterEl = leiste.createEl("button", {
      cls: "bsc-tab",
    });
    this.aktualisiereStudienReiter();
    this.studienReiterEl.onclick = () => this.setzePane("study");
  }

  private setzePane(pane: "bible" | "study"): void {
    this.koerperEl.dataset.pane = pane;
    for (const reiter of Array.from(this.contentEl.querySelectorAll<HTMLElement>(".bsc-tab"))) {
      reiter.toggleClass("is-active", reiter === this.studienReiterEl ? pane === "study" : pane === "bible");
    }
  }

  private oeffneAuswahl(): void {
    new BookPickerModal(this.app, this.book, this.chapter, (buch, kapitel, vers) => {
      void this.gotoPosition(buch, kapitel, vers);
    }).open();
  }

  async gotoPosition(book: BibleBook, chapter: number, verse: number | null): Promise<void> {
    hidePopover();
    this.book = book;
    this.chapter = Math.min(Math.max(chapter, 1), book.chapters);
    this.activeVerse = verse;
    await this.zeichneKapitel();
    this.app.workspace.requestSaveLayout();
  }

  async refresh(): Promise<void> {
    await this.zeichneKapitel();
  }

  /** Zeichnet nur den Studienbereich neu. */
  async refreshStudy(): Promise<void> {
    await this.studium?.refresh();
  }

  // ------------------------------------------------------------------ Anzeige

  private async zeichneKapitel(optionen: { behaltePosition?: boolean } = {}): Promise<void> {
    if (!this.inhaltEl) return;

    const lauf = ++this.zeichenLauf;
    // Buch und Kapitel werden festgehalten: `this.book` kann sich während des
    // Lesens ändern, das gelesene Markdown gehört aber zu diesen beiden.
    const buch = this.book;
    const kapitel = this.chapter;

    const einstellungen = this.einstellungen();
    this.titelTextEl.setText(`${buch.name} ${kapitel}`);

    const markdown = await readChapter(this.app, buch, kapitel, einstellungen.bibleFolder);

    // Inzwischen wurde ein neuerer Vorgang gestartet — dieses Ergebnis ist alt.
    if (lauf !== this.zeichenLauf) return;

    const warGescrollt = this.inhaltEl.scrollTop > 0;
    const vorherigeLeseposition = this.inhaltEl.scrollTop;
    this.inhaltEl.empty();

    this.rohesKapitel = markdown;

    if (markdown === null) {
      this.modell = null;
      this.zeigeFehlend(chapterPath(buch, kapitel, einstellungen.bibleFolder));
      await this.studium.setVerse(buch, kapitel, null);
      return;
    }

    this.modell = buildChapterViewModel(buch, kapitel, markdown);
    this.zeichneModell(this.modell);
    await this.studium.setVerse(buch, kapitel, this.activeVerse);

    // Once more here: `setVerse` reads notes and media, and in that gap a newer
    // pass may already have drawn a different chapter. Text and model then
    // belong to it — only the reading position below would still come from
    // this run, and would scroll inside someone else's chapter.
    if (lauf !== this.zeichenLauf) return;

    this.aktualisiereStudienReiter();

    // Wird nur neu gezeichnet, weil sich die Datei geändert hat, soll die
    // Ansicht dort stehen bleiben, wo gelesen wurde — nicht an den Anfang
    // springen und nicht den aktiven Vers in die Mitte ziehen.
    if (optionen.behaltePosition) this.inhaltEl.scrollTop = vorherigeLeseposition;
    else if (this.activeVerse !== null) this.springeZuVers(this.activeVerse, warGescrollt);
    else this.inhaltEl.scrollTop = 0;
  }

  private zeichneModell(modell: ChapterViewModel): void {
    const kapitel = this.inhaltEl.createDiv({ cls: "bsc-chapter" });

    kapitel.createEl("h1", { cls: "bsc-chapter-title", text: modell.title });
    const unterzeile = kapitel.createDiv({ cls: "bsc-chapter-sub" });
    unterzeile.createSpan({
      cls: "bsc-badge",
      text: translationLabel(this.einstellungen().language),
    });
    unterzeile.createSpan({ text: `${modell.testamentLabel} · ${modell.categoryLabel}` });

    if (modell.verses.length === 0) {
      kapitel.createDiv({
        cls: "bsc-leer",
        text: "In dieser Datei wurden keine Verse gefunden. Erwartet wird je Vers eine Zeile „###### <Nummer>“.",
      });
      return;
    }

    for (const vers of modell.verses) this.zeichneVers(kapitel, vers);
  }

  private zeichneVers(kapitel: HTMLElement, vers: VerseVM): void {
    const zeile = kapitel.createDiv({
      cls: "bsc-verse",
      attr: { "data-verse": String(vers.number) },
    });
    if (vers.number === this.activeVerse) zeile.addClass("is-active");

    const nummernSpalte = zeile.createDiv({ cls: "bsc-verse-num-col" });
    const nummer = nummernSpalte.createEl("button", {
      cls: "bsc-verse-num",
      text: String(vers.number),
      attr: { "aria-label": `Vers ${vers.number} — Menü öffnen` },
    });
    nummer.onclick = (ereignis) => {
      ereignis.stopPropagation();
      void this.setzeAktivenVers(vers.number);
      this.zeigeVersMenue(vers.number, nummer.getBoundingClientRect());
    };

    this.baueAbzeichen(nummernSpalte, vers.number);

    const text = zeile.createDiv({ cls: "bsc-verse-text" });
    for (const stueck of vers.segments) {
      const span = text.createSpan({
        text: stueck.text,
        attr: { "data-plain-start": String(stueck.plainStart) },
      });
      if (!stueck.color) continue;

      span.addClass("bsc-highlight");
      span.dataset.color = stueck.color;
      span.dataset.hlIndex = String(stueck.highlightIndex);
      span.setAttribute("aria-label", "Markierung — Menü öffnen");
      span.onclick = (ereignis) => {
        ereignis.stopPropagation();
        void this.setzeAktivenVers(vers.number);
        this.zeigeMarkierungsMenue(
          vers.number,
          stueck.highlightIndex,
          stueck.color as HighlightColor,
          span.getBoundingClientRect(),
        );
      };
    }

    zeile.addEventListener("click", () => {
      const auswahl = this.fenster.getSelection();
      if (auswahl && !auswahl.isCollapsed && auswahl.toString().trim()) return;
      void this.setzeAktivenVers(vers.number);
    });
  }

  private zeigeFehlend(pfad: string): void {
    const kasten = this.inhaltEl.createDiv({ cls: "bsc-leer" });
    kasten.createDiv({ text: `${this.book.name} ${this.chapter} wurde nicht gefunden.` });
    kasten.createEl("code", { text: pfad });
    kasten.createDiv({
      cls: "bsc-leer-hinweis",
      text: "Stimmt der Bibel-Ordnerpfad in den Einstellungen?",
    });
  }

  private async setzeAktivenVers(nummer: number): Promise<void> {
    if (this.activeVerse === nummer) return;
    this.activeVerse = nummer;
    for (const el of Array.from(this.inhaltEl.querySelectorAll<HTMLElement>(".bsc-verse"))) {
      el.toggleClass("is-active", el.dataset.verse === String(nummer));
    }
    this.aktualisiereStudienReiter();
    await this.studium.setVerse(this.book, this.chapter, nummer);
    this.app.workspace.requestSaveLayout();
  }

  /**
   * Beschriftung des zweiten Reiters.
   *
   * Kurz gehalten: der Reiter teilt sich die Breite mit „Bibel“, und
   * „V. 2 (Persönliches Studium)“ passte dort nie hinein — es wurde
   * abgeschnitten und war damit weder kurz noch vollständig. Welcher Vers
   * gemeint ist, ist die Auskunft, auf die es ankommt.
   */
  private aktualisiereStudienReiter(): void {
    if (!this.studienReiterEl) return;
    this.studienReiterEl.empty();
    setIcon(this.studienReiterEl.createSpan({ cls: "bsc-tab-icon" }), "gem");
    this.studienReiterEl.createSpan({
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
   * Breite, damit die Lesekante von Vers zu Vers nicht flattert.
   */
  private baueAbzeichen(spalte: HTMLElement, verseNumber: number): void {
    const anzahl = this.indexer.countFor(this.book, this.chapter, verseNumber);
    if (anzahl === 0) return;

    const abzeichen = spalte.createEl("button", {
      cls: "bsc-verse-badge",
      attr: { "aria-label": `${anzahl} verknüpfte Notiz${anzahl > 1 ? "en" : ""} anzeigen` },
    });
    setIcon(abzeichen.createSpan(), "notebook-pen");
    abzeichen.createSpan({ text: String(anzahl) });
    abzeichen.onclick = (ereignis) => {
      ereignis.stopPropagation();
      void this.setzeAktivenVers(verseNumber);
      if (this.schmal) this.setzePane("study");
    };
  }

  /** Zeichnet nur die Abzeichen neu, ohne das ganze Kapitel anzufassen. */
  private aktualisiereAbzeichen(): void {
    if (!this.modell) return;
    for (const vers of this.modell.verses) {
      const zeile = this.inhaltEl.querySelector<HTMLElement>(
        `.bsc-verse[data-verse="${vers.number}"]`,
      );
      const spalte = zeile?.querySelector<HTMLElement>(".bsc-verse-num-col");
      if (!spalte) continue;

      spalte.querySelector(".bsc-verse-badge")?.remove();
      this.baueAbzeichen(spalte, vers.number);
    }
  }

  private springeZuVers(nummer: number, ohneHervorhebung = false): void {
    const ziel = this.inhaltEl.querySelector<HTMLElement>(`.bsc-verse[data-verse="${nummer}"]`);
    if (!ziel) return;
    this.fenster.requestAnimationFrame(() => {
      const abstand = ziel.getBoundingClientRect().top - this.inhaltEl.getBoundingClientRect().top;
      this.inhaltEl.scrollTop += abstand - this.inhaltEl.clientHeight / 2 + ziel.offsetHeight / 2;
      if (ohneHervorhebung) return;
      ziel.addClass("is-pulsing");
      this.fenster.setTimeout(() => ziel.removeClass("is-pulsing"), 1600);
    });
  }

  // ------------------------------------------------------------ Verstexte

  private klartextVon(verse: number): string | null {
    return this.modell?.verses.find((v) => v.number === verse)?.plainText ?? null;
  }

  /**
   * Verstext samt Auszeichnung, so wie er in der Datei steht.
   *
   * Aus den Segmenten liesse er sich nicht verlustfrei zusammensetzen — das
   * Farbemoji ist dort schon abgetrennt, jede Markierung käme als gelb
   * zurück. Deshalb wird der Ausschnitt aus dem Kapiteltext genommen.
   */
  private rohtextVon(verse: number): string | null {
    const vers = this.modell?.verses.find((v) => v.number === verse);
    if (!vers || this.rohesKapitel === null) return null;
    return this.rohesKapitel.slice(vers.textStart, vers.textEnd);
  }

  /**
   * Gehört dieser Pfad zu dem Kapitel, das gerade auf dem Schirm steht?
   *
   * Verglichen wird gegen `this.modell` und nicht gegen `this.book`: das
   * Modell gehört zum gezeichneten Text, die beiden Felder nur zur zuletzt
   * angeforderten Stelle. Beide Seiten werden nach NFC vereinheitlicht —
   * unter macOS steht der Umlaut auf der Platte zerlegt.
   */
  private istAngezeigteKapiteldatei(pfad: string): boolean {
    const modell = this.modell;
    if (!modell) return false;
    const erwartet = chapterPath(modell.book, modell.chapter, this.einstellungen().bibleFolder);
    return normalizePath(pfad) === normalizePath(erwartet);
  }

  /**
   * Legt Text in die Zwischenablage und meldet erst danach Vollzug.
   *
   * Vorher stand die Meldung „Kopiert“ unabhängig davon, ob es geklappt hat:
   * das Versprechen von `clipboard.writeText` wurde weggeworfen. Schlägt es
   * fehl — verweigerte Berechtigung, kein sicherer Kontext —, hatte der
   * Nutzer die Bestätigung und nichts in der Zwischenablage.
   */
  private async kopiere(text: string, meldung: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      new Notice(meldung);
    } catch (fehler) {
      new Notice(`In die Zwischenablage kopieren ist fehlgeschlagen: ${String(fehler)}`);
    }
  }

  private stelleFuer(verse: number): ScriptureRef {
    return { book: this.book, chapter: this.chapter, startVerse: verse, endVerse: verse };
  }

  // ------------------------------------------------------------------- Menüs

  private zeigeVersMenue(verseNumber: number, anker: DOMRect): void {
    this.zeigeMenue(
      versMenue({
        stelle: this.stelleFuer(verseNumber),
        sprache: this.einstellungen().language,
        notizAnlegen: () => void this.legeNotizAn(verseNumber),
        mediumAnhaengen: () => {
          void this.setzeAktivenVers(verseNumber);
          this.haengeMediumAn(verseNumber);
        },
        oeffneExtern: (url) => oeffneExtern(this.fenster, url),
        kopiere: (text, meldung) => void this.kopiere(text, meldung),
        faerbeVers: (farbe) => void this.markiereGanzenVers(verseNumber, farbe),
      }),
      anker,
    );
  }

  /**
   * Markiert den ganzen Vers — und fragt vorher, wenn dabei etwas wegfiele.
   *
   * `highlightWholeVerse` baut den Vers aus reinem Text neu auf; sämtliche
   * Teilmarkierungen sind danach fort. Im Menü steht dieselbe Farbreihe wie
   * bei der Auswahl, wo sie nichts wegnimmt — der Unterschied ist von aussen
   * nicht zu sehen, und rückgängig macht ihn nichts.
   *
   * Gefragt wird nur, wenn tatsächlich etwas verloren ginge. Eine Rückfrage,
   * die immer kommt, wird weggeklickt und schützt dann nichts mehr.
   */
  private async markiereGanzenVers(verseNumber: number, farbe: HighlightColor): Promise<void> {
    const zaehle = () => {
      const roh = this.rohtextVon(verseNumber);
      return roh === null ? 0 : countHighlights(roh);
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
        void this.markiereGanzenVers(verseNumber, farbe);
        return;
      }
      void this.schreibeAenderung(verseNumber, (verstext) =>
        highlightWholeVerse(verstext, farbe),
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

  private pruefeAuswahl(): void {
    const auswahl = this.fenster.getSelection();
    if (!auswahl || auswahl.isCollapsed || !auswahl.toString().trim()) {
      // Aufgehobene Auswahl: die nächste darf dasselbe Menü wieder öffnen.
      this.zuletzteAuswahl = null;
      return;
    }

    const anfang = this.klartextPosition(auswahl.anchorNode, auswahl.anchorOffset);
    const ende = this.klartextPosition(auswahl.focusNode, auswahl.focusOffset);
    if (!anfang || !ende || anfang.verseNumber !== ende.verseNumber) return;

    const von = Math.min(anfang.offset, ende.offset);
    const bis = Math.max(anfang.offset, ende.offset);
    const verseNumber = anfang.verseNumber;
    const text = auswahl.toString().trim();

    // Steht das Menü schon für genau diese Auswahl, bleibt es stehen.
    const kennung = `${verseNumber}:${von}-${bis}`;
    if (kennung === this.zuletzteAuswahl && isPopoverOpen()) return;
    this.zuletzteAuswahl = kennung;

    void this.setzeAktivenVers(verseNumber);

    // Die Auswahl aufheben, sobald etwas gewählt ist: sonst bliebe der Text
    // hervorgehoben, während sich darüber schon die Karte oder das Modal öffnet.
    const auswahlAufheben = () => this.fenster.getSelection()?.removeAllRanges();

    this.zeigeMenue(
      auswahlMenue({
        stelle: this.stelleFuer(verseNumber),
        sprache: this.einstellungen().language,
        auswahl: text,
        faerbeAuswahl: (farbe) => {
          auswahlAufheben();
          void this.schreibeAenderung(verseNumber, (verstext) =>
            applyHighlight(verstext, von, bis, farbe),
          );
        },
        notizAusAuswahl: () => {
          auswahlAufheben();
          void this.legeNotizAn(verseNumber, text);
        },
        kopiere: (zitat, meldung) => void this.kopiere(zitat, meldung),
      }),
      auswahl.getRangeAt(0).getBoundingClientRect(),
    );
  }

  private zeigeMarkierungsMenue(
    verseNumber: number,
    highlightIndex: number,
    aktuell: HighlightColor,
    anker: DOMRect,
  ): void {
    this.zeigeMenue(
      markierungsMenue({
        aktuelleFarbe: aktuell,
        faerbeMarkierung: (farbe) =>
          void this.schreibeAenderung(verseNumber, (verstext) =>
            recolorHighlight(verstext, highlightIndex, farbe),
          ),
        notizZurMarkierung: () => {
          const roh = this.rohtextVon(verseNumber);
          const ausschnitt = roh ? highlightText(roh, highlightIndex) : null;
          void this.legeNotizAn(verseNumber, ausschnitt ?? undefined);
        },
        entferneMarkierung: () =>
          void this.schreibeAenderung(verseNumber, (verstext) =>
            removeHighlight(verstext, highlightIndex),
          ),
      }),
      anker,
    );
  }

  /** Zeigt ein Menü im Fenster dieser Ansicht. */
  private zeigeMenue(eintraege: PopoverEntry[], anker: DOMRect): void {
    showPopover(eintraege, anker, this.contentEl.ownerDocument);
  }

  private klartextPosition(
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

    const stueck = knoten.parentElement?.closest<HTMLElement>("[data-plain-start]");
    const zeile = stueck?.closest<HTMLElement>(".bsc-verse");
    if (!stueck || !zeile || !this.inhaltEl.contains(zeile)) return null;

    return {
      verseNumber: Number(zeile.dataset.verse),
      offset: Number(stueck.dataset.plainStart) + offset,
    };
  }

  /** Öffnet die Medienauswahl für einen Vers. */
  private haengeMediumAn(verseNumber: number): void {
    new MediaPickerModal(this.app, (datei) => {
      void (async () => {
        await this.medien.verknuepfe(this.book, this.chapter, verseNumber, datei);
        await this.studium.refresh();
      })();
    }).open();
  }

  private async legeNotizAn(verseNumber: number, highlight?: string): Promise<void> {
    const verstext = this.klartextVon(verseNumber);
    if (!verstext) {
      new Notice("Der Verstext konnte nicht gelesen werden.");
      return;
    }
    await createVerseNote(
      this.app,
      this.einstellungen(),
      this.stelleFuer(verseNumber),
      verstext,
      highlight,
    );
  }

  /**
   * Schreibt eine Markierung — in das Kapitel, das gerade *angezeigt* wird.
   *
   * Bewusst `this.modell` und nicht `this.book`/`this.chapter`: Der Nutzer
   * markiert, was er sieht. Das Modell gehört zum gezeichneten Text, die
   * beiden Felder nur zur zuletzt angeforderten Stelle.
   *
   * Aus demselben Grund geht der gezeichnete Verstext mit auf die Reise. Die
   * Änderung trägt Zahlen mit sich — Klartextpositionen einer Auswahl, die
   * laufende Nummer einer Markierung —, und die gelten nur für genau diesen
   * Wortlaut. Steht in der Datei etwas anderes, wird nicht geschrieben.
   */
  private async schreibeAenderung(
    verseNumber: number,
    aenderung: (verseMarkdown: string) => OpResult,
  ): Promise<void> {
    const modell = this.modell;
    if (!modell) return;

    const gezeichneterVerstext = this.rohtextVon(verseNumber);
    if (gezeichneterVerstext === null) {
      new Notice("Der Verstext konnte nicht gelesen werden.");
      return;
    }

    const erfolg = await changeVerseHighlight(
      this.app,
      modell.book,
      modell.chapter,
      verseNumber,
      this.einstellungen().bibleFolder,
      gezeichneterVerstext,
      aenderung,
    );
    // Auch nach einer abgelehnten Änderung neu zeichnen: dann steht wieder
    // das auf dem Schirm, was in der Datei steht.
    await this.zeichneKapitel({ behaltePosition: true });
    void erfolg;
  }
}
