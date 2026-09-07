import { ItemView, Notice, WorkspaceLeaf, setIcon } from "obsidian";
import type { BibleBook, HighlightColor } from "../core/types";
import type { BibleStudySettings } from "../core/settings";
import { BIBLE_BOOKS } from "../data/bibleBooks";
import { parseReference, formatRef } from "../core/referenceParser";
import { nextChapter, previousChapter } from "../core/navigation";
import { buildChapterViewModel, type ChapterViewModel, type VerseVM } from "../core/chapterViewModel";
import { chapterPath } from "../core/pathResolver";
import { translationLabel, jwLibraryUrl, wolUrl } from "../core/languageService";
import {
  applyHighlight,
  highlightWholeVerse,
  recolorHighlight,
  removeHighlight,
} from "../core/highlightOps";
import { readChapter } from "../obsidian/vaultAccess";
import { changeVerseHighlight } from "../obsidian/highlightWriter";
import { BookPickerModal } from "./BookPickerModal";
import { showPopover, hidePopover, type PopoverEntry } from "../ui/Popover";

export const BIBLE_VIEW_TYPE = "bible-reader-view";

interface ReaderState {
  bookNumber: number;
  chapter: number;
  verse: number | null;
}

/**
 * Die Bibel-Ansicht.
 *
 * Zuständig fürs Anzeigen, Blättern und die drei Kontextmenüs. Was angezeigt
 * wird, entscheidet das Anzeigemodell aus dem Kern; was beim Markieren mit
 * dem Text geschieht, entscheidet highlightOps. Diese Klasse baut Elemente
 * und verdrahtet Eingaben — mehr nicht.
 */
export class BibleReaderView extends ItemView {
  private book: BibleBook = BIBLE_BOOKS[0];
  private chapter = 1;
  private activeVerse: number | null = null;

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
    await super.setState(state, result as never);
    await this.zeichneKapitel();
  }

  override async onOpen(): Promise<void> {
    const wurzel = this.contentEl;
    wurzel.empty();
    wurzel.addClass("bsc-reader");

    this.baueNavigation(wurzel.createDiv({ cls: "bsc-nav" }));
    this.inhaltEl = wurzel.createDiv({ cls: "bsc-body" });

    // Menü 2 hängt am Loslassen der Maus, nicht am Klick: erst dann steht
    // die Auswahl fest.
    this.registerDomEvent(this.inhaltEl, "mouseup", () => {
      window.setTimeout(() => this.pruefeAuswahl(), 0);
    });

    await this.zeichneKapitel();
  }

  override async onClose(): Promise<void> {
    hidePopover();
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

  private oeffneAuswahl(): void {
    new BookPickerModal(this.app, this.book, this.chapter, (buch, kapitel) => {
      void this.gotoPosition(buch, kapitel, null);
    }).open();
  }

  /** Öffentlicher Einstieg: springt an eine Stelle und zeigt sie an. */
  async gotoPosition(book: BibleBook, chapter: number, verse: number | null): Promise<void> {
    hidePopover();
    this.book = book;
    this.chapter = Math.min(Math.max(chapter, 1), book.chapters);
    this.activeVerse = verse;
    await this.zeichneKapitel();
    this.app.workspace.requestSaveLayout();
  }

  /** Zeichnet das aktuelle Kapitel neu, ohne die Position zu verändern. */
  async refresh(): Promise<void> {
    await this.zeichneKapitel();
  }

  // ------------------------------------------------------------------ Anzeige

  private async zeichneKapitel(): Promise<void> {
    if (!this.inhaltEl) return;

    const einstellungen = this.einstellungen();
    this.titelTextEl.setText(`${this.book.name} ${this.chapter}`);

    const markdown = await readChapter(this.app, this.book, this.chapter, einstellungen.bibleFolder);

    const vorherigerStand = this.inhaltEl.scrollTop;
    this.inhaltEl.empty();

    if (markdown === null) {
      this.zeigeFehlend(chapterPath(this.book, this.chapter, einstellungen.bibleFolder));
      return;
    }

    this.zeichneModell(buildChapterViewModel(this.book, this.chapter, markdown));

    if (this.activeVerse !== null) {
      this.springeZuVers(this.activeVerse, vorherigerStand > 0);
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
      this.setzeAktivenVers(vers.number);
      this.zeigeVersMenue(vers.number, nummer.getBoundingClientRect());
    };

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
        this.setzeAktivenVers(vers.number);
        this.zeigeMarkierungsMenue(
          vers.number,
          stueck.highlightIndex,
          stueck.color as HighlightColor,
          span.getBoundingClientRect(),
        );
      };
    }

    // Klick auf die Zeile wechselt nur den Vers — kein Menü, keine Überraschung.
    zeile.addEventListener("click", () => {
      const auswahl = window.getSelection();
      if (auswahl && !auswahl.isCollapsed && auswahl.toString().trim()) return;
      this.setzeAktivenVers(vers.number);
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

  private setzeAktivenVers(nummer: number): void {
    if (this.activeVerse === nummer) return;
    this.activeVerse = nummer;
    for (const el of Array.from(this.inhaltEl.querySelectorAll<HTMLElement>(".bsc-verse"))) {
      el.toggleClass("is-active", el.dataset.verse === String(nummer));
    }
    this.app.workspace.requestSaveLayout();
  }

  private springeZuVers(nummer: number, ohneHervorhebung = false): void {
    const ziel = this.inhaltEl.querySelector<HTMLElement>(`.bsc-verse[data-verse="${nummer}"]`);
    if (!ziel) return;
    window.requestAnimationFrame(() => {
      const abstand = ziel.getBoundingClientRect().top - this.inhaltEl.getBoundingClientRect().top;
      this.inhaltEl.scrollTop += abstand - this.inhaltEl.clientHeight / 2 + ziel.offsetHeight / 2;
      if (ohneHervorhebung) return;
      ziel.addClass("is-pulsing");
      window.setTimeout(() => ziel.removeClass("is-pulsing"), 1600);
    });
  }

  // ------------------------------------------------------------------- Menüs

  /** Menü 1 — Klick auf die Versnummer. */
  private zeigeVersMenue(verseNumber: number, anker: DOMRect): void {
    const stelle = {
      book: this.book,
      chapter: this.chapter,
      startVerse: verseNumber,
      endVerse: verseNumber,
    };
    const sprache = this.einstellungen().language;

    const eintraege: PopoverEntry[] = [
      {
        kind: "icon",
        icon: "smartphone",
        label: "In JW Library öffnen",
        run: () => {
          hidePopover();
          window.open(jwLibraryUrl(stelle, sprache));
        },
      },
      {
        kind: "icon",
        icon: "globe",
        label: "Auf wol.jw.org öffnen",
        run: () => {
          hidePopover();
          window.open(wolUrl(stelle, sprache));
        },
      },
      {
        kind: "icon",
        icon: "link",
        label: "Link kopieren",
        run: () => {
          hidePopover();
          const link = `[[${this.book.name} ${this.chapter}#${verseNumber}|${formatRef(stelle, true)}]]`;
          void navigator.clipboard.writeText(link);
          new Notice(`Kopiert: ${link}`);
        },
      },
      { kind: "divider" },
      {
        kind: "colors",
        run: (farbe) => {
          hidePopover();
          void this.schreibeAenderung(verseNumber, (verstext) =>
            highlightWholeVerse(verstext, farbe),
          );
        },
      },
    ];

    showPopover(eintraege, anker);
  }

  /** Menü 2 — Textauswahl innerhalb eines Verses. */
  private pruefeAuswahl(): void {
    const auswahl = window.getSelection();
    if (!auswahl || auswahl.isCollapsed || !auswahl.toString().trim()) return;

    const anfang = this.klartextPosition(auswahl.anchorNode, auswahl.anchorOffset);
    const ende = this.klartextPosition(auswahl.focusNode, auswahl.focusOffset);
    if (!anfang || !ende || anfang.verseNumber !== ende.verseNumber) return;

    const von = Math.min(anfang.offset, ende.offset);
    const bis = Math.max(anfang.offset, ende.offset);
    const verseNumber = anfang.verseNumber;
    const text = auswahl.toString();

    this.setzeAktivenVers(verseNumber);

    const eintraege: PopoverEntry[] = [
      {
        kind: "colors",
        run: (farbe) => {
          hidePopover();
          window.getSelection()?.removeAllRanges();
          void this.schreibeAenderung(verseNumber, (verstext) =>
            applyHighlight(verstext, von, bis, farbe),
          );
        },
      },
      { kind: "divider" },
      {
        kind: "icon",
        icon: "copy",
        label: "Mit Quellenangabe kopieren",
        run: () => {
          hidePopover();
          const stelle = {
            book: this.book,
            chapter: this.chapter,
            startVerse: verseNumber,
            endVerse: verseNumber,
          };
          const zitat = `„${text.trim()}“ — ${formatRef(stelle)} (${translationLabel(
            this.einstellungen().language,
          )})`;
          void navigator.clipboard.writeText(zitat);
          new Notice("Mit Quellenangabe kopiert.");
        },
      },
    ];

    showPopover(eintraege, auswahl.getRangeAt(0).getBoundingClientRect());
  }

  /** Menü 3 — Klick auf eine bestehende Markierung. */
  private zeigeMarkierungsMenue(
    verseNumber: number,
    highlightIndex: number,
    aktuell: HighlightColor,
    anker: DOMRect,
  ): void {
    const eintraege: PopoverEntry[] = [
      {
        kind: "colors",
        active: aktuell,
        run: (farbe) => {
          hidePopover();
          if (farbe === aktuell) return;
          void this.schreibeAenderung(verseNumber, (verstext) =>
            recolorHighlight(verstext, highlightIndex, farbe),
          );
        },
      },
      { kind: "divider" },
      {
        kind: "icon",
        icon: "trash-2",
        label: "Markierung entfernen",
        danger: true,
        run: () => {
          hidePopover();
          void this.schreibeAenderung(verseNumber, (verstext) =>
            removeHighlight(verstext, highlightIndex),
          );
        },
      },
    ];

    showPopover(eintraege, anker);
  }

  /**
   * Wandelt eine Stelle im angezeigten Text in eine Position im Klartext des
   * Verses um. Jedes Textstück trägt dafür seinen Anfang als Attribut.
   */
  private klartextPosition(
    knoten: Node | null,
    offset: number,
  ): { verseNumber: number; offset: number } | null {
    if (!knoten) return null;
    const element =
      knoten.nodeType === Node.TEXT_NODE ? knoten.parentElement : (knoten as HTMLElement);
    const stueck = element?.closest<HTMLElement>("[data-plain-start]");
    const zeile = stueck?.closest<HTMLElement>(".bsc-verse");
    if (!stueck || !zeile || !this.inhaltEl.contains(zeile)) return null;

    return {
      verseNumber: Number(zeile.dataset.verse),
      offset: Number(stueck.dataset.plainStart) + offset,
    };
  }

  /** Führt eine Änderung durch und zeichnet das Kapitel neu. */
  private async schreibeAenderung(
    verseNumber: number,
    aenderung: Parameters<typeof changeVerseHighlight>[5],
  ): Promise<void> {
    const erfolg = await changeVerseHighlight(
      this.app,
      this.book,
      this.chapter,
      verseNumber,
      this.einstellungen().bibleFolder,
      aenderung,
    );
    if (erfolg) await this.zeichneKapitel();
  }
}
