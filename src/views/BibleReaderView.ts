import { ItemView, Notice, WorkspaceLeaf, setIcon } from "obsidian";
import type { BibleBook } from "../core/types";
import type { BibleStudySettings } from "../core/settings";
import { BIBLE_BOOKS } from "../data/bibleBooks";
import { parseReference, formatRef } from "../core/referenceParser";
import { nextChapter, previousChapter } from "../core/navigation";
import { buildChapterViewModel, type ChapterViewModel } from "../core/chapterViewModel";
import { chapterPath } from "../core/pathResolver";
import { translationLabel } from "../core/languageService";
import { readChapter } from "../obsidian/vaultAccess";
import { BookPickerModal } from "./BookPickerModal";

export const BIBLE_VIEW_TYPE = "bible-reader-view";

interface ReaderState {
  bookNumber: number;
  chapter: number;
  verse: number | null;
}

/**
 * Die Bibel-Ansicht.
 *
 * Zuständig fürs Anzeigen und Blättern. Was angezeigt wird, entscheidet
 * ausschliesslich das Anzeigemodell aus dem Kern — diese Klasse baut daraus
 * Elemente und verdrahtet Eingaben.
 */
export class BibleReaderView extends ItemView {
  private book: BibleBook = BIBLE_BOOKS[0];
  private chapter = 1;
  private activeVerse: number | null = null;

  private titelKnopfEl!: HTMLElement;
  private titelTextEl!: HTMLElement;
  private omniEl!: HTMLInputElement;
  private inhaltEl!: HTMLElement;

  constructor(
    leaf: WorkspaceLeaf,
    private einstellungen: () => BibleStudySettings,
  ) {
    super(leaf);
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

  /** Position überdauert einen Neustart von Obsidian. */
  override getState(): Record<string, unknown> {
    return {
      bookNumber: this.book.number,
      chapter: this.chapter,
      verse: this.activeVerse,
    } satisfies ReaderState as unknown as Record<string, unknown>;
  }

  override async setState(state: unknown, result: unknown): Promise<void> {
    const s = state as Partial<ReaderState> | null;
    const buch = BIBLE_BOOKS[(s?.bookNumber ?? 1) - 1];
    if (buch) {
      this.book = buch;
      const kapitel = s?.chapter ?? 1;
      this.chapter = kapitel >= 1 && kapitel <= buch.chapters ? kapitel : 1;
      this.activeVerse = s?.verse ?? null;
    }
    // Der Grundtyp erwartet den Aufruf; die Signatur ist absichtlich weit.
    await super.setState(state, result as never);
    await this.zeichneKapitel();
  }

  override async onOpen(): Promise<void> {
    const wurzel = this.contentEl;
    wurzel.empty();
    wurzel.addClass("bsc-reader");

    this.baueNavigation(wurzel.createDiv({ cls: "bsc-nav" }));
    this.inhaltEl = wurzel.createDiv({ cls: "bsc-body" });

    await this.zeichneKapitel();
  }

  override async onClose(): Promise<void> {
    this.contentEl.empty();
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

    this.titelKnopfEl = leiste.createEl("button", {
      cls: "bsc-nav-title",
      attr: { "aria-label": "Buch und Kapitel wählen" },
    });
    this.titelTextEl = this.titelKnopfEl.createSpan();
    setIcon(this.titelKnopfEl.createSpan({ cls: "bsc-nav-chevron" }), "chevron-down");
    this.titelKnopfEl.onclick = () => this.oeffneAuswahl();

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

  private oeffneAuswahl(): void {
    new BookPickerModal(this.app, this.book, this.chapter, (buch, kapitel) => {
      void this.gotoPosition(buch, kapitel, null);
    }).open();
  }

  /** Öffentlicher Einstieg: springt an eine Stelle und zeigt sie an. */
  async gotoPosition(book: BibleBook, chapter: number, verse: number | null): Promise<void> {
    this.book = book;
    this.chapter = Math.min(Math.max(chapter, 1), book.chapters);
    this.activeVerse = verse;
    await this.zeichneKapitel();
    this.app.workspace.requestSaveLayout();
  }

  // ------------------------------------------------------------------ Anzeige

  private async zeichneKapitel(): Promise<void> {
    if (!this.inhaltEl) return;

    const einstellungen = this.einstellungen();
    this.titelTextEl.setText(`${this.book.name} ${this.chapter}`);

    const markdown = await readChapter(
      this.app,
      this.book,
      this.chapter,
      einstellungen.bibleFolder,
    );

    this.inhaltEl.empty();

    if (markdown === null) {
      this.zeigeFehlend(chapterPath(this.book, this.chapter, einstellungen.bibleFolder));
      return;
    }

    const modell = buildChapterViewModel(this.book, this.chapter, markdown);
    this.zeichneModell(modell);

    if (this.activeVerse !== null) {
      this.springeZuVers(this.activeVerse);
    } else {
      this.inhaltEl.scrollTop = 0;
    }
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

    for (const vers of modell.verses) {
      const zeile = kapitel.createDiv({ cls: "bsc-verse", attr: { "data-verse": String(vers.number) } });
      if (vers.number === this.activeVerse) zeile.addClass("is-active");

      const nummernSpalte = zeile.createDiv({ cls: "bsc-verse-num-col" });
      const nummer = nummernSpalte.createEl("button", {
        cls: "bsc-verse-num",
        text: String(vers.number),
        attr: { "aria-label": `Vers ${vers.number}` },
      });
      nummer.onclick = (ereignis) => {
        ereignis.stopPropagation();
        this.setzeAktivenVers(vers.number);
      };

      const text = zeile.createDiv({ cls: "bsc-verse-text" });
      for (const stueck of vers.segments) {
        if (stueck.color) {
          text.createSpan({
            cls: "bsc-highlight",
            text: stueck.text,
            attr: { "data-color": stueck.color },
          });
        } else {
          text.createSpan({ text: stueck.text });
        }
      }

      // Ein Klick auf die Zeile wechselt den Vers, ohne etwas aufzuklappen.
      // Eine laufende Textauswahl darf das nicht auslösen.
      zeile.addEventListener("click", () => {
        const auswahl = window.getSelection();
        if (auswahl && !auswahl.isCollapsed && auswahl.toString().trim()) return;
        this.setzeAktivenVers(vers.number);
      });
    }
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

  private setzeAktivenVers(nummer: number): void {
    if (this.activeVerse === nummer) return;
    this.activeVerse = nummer;
    for (const el of Array.from(this.inhaltEl.querySelectorAll<HTMLElement>(".bsc-verse"))) {
      el.toggleClass("is-active", el.dataset.verse === String(nummer));
    }
    this.app.workspace.requestSaveLayout();
  }

  private springeZuVers(nummer: number): void {
    const ziel = this.inhaltEl.querySelector<HTMLElement>(`.bsc-verse[data-verse="${nummer}"]`);
    if (!ziel) {
      new Notice(`Vers ${nummer} gibt es in ${this.book.name} ${this.chapter} nicht.`);
      return;
    }
    // Erst nach dem Layout mittig setzen, sonst stimmen die Höhen noch nicht.
    window.requestAnimationFrame(() => {
      const abstand = ziel.getBoundingClientRect().top - this.inhaltEl.getBoundingClientRect().top;
      this.inhaltEl.scrollTop +=
        abstand - this.inhaltEl.clientHeight / 2 + ziel.offsetHeight / 2;
      ziel.addClass("is-pulsing");
      window.setTimeout(() => ziel.removeClass("is-pulsing"), 1600);
    });
  }

  /** Zeichnet das aktuelle Kapitel neu, ohne die Position zu verändern. */
  async refresh(): Promise<void> {
    await this.zeichneKapitel();
  }

  /** Für Befehle und Ribbon: aktuelle Stelle als Text. */
  aktuelleStelle(): string {
    return formatRef({
      book: this.book,
      chapter: this.chapter,
      startVerse: this.activeVerse,
      endVerse: this.activeVerse,
    });
  }
}
