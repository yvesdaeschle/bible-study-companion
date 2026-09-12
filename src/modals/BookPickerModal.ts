import { App, Modal, setIcon } from "obsidian";
import type { BibleBook } from "../core/types";
import { BIBLE_BOOKS } from "../data/bibleBooks";
import { findBook, normalizeBookKey, parseReference } from "../core/referenceParser";
import { TESTAMENT_LABELS } from "../core/chapterViewModel";

/** Anzeigeform der Buchnamen im Raster. */
export type NameMode = "auto" | "full" | "short";

/**
 * Buch- und Kapitelauswahl im Stil der JW Library.
 *
 * Die Bücher stehen nach Hebräisch-Aramäischen und Christlichen Griechischen
 * Schriften getrennt. Ist wenig Platz, schaltet das Raster auf Kurznamen um —
 * gemessen wird der tatsächlich verfügbare Platz, nicht die Fenstergrösse.
 */
export class BookPickerModal extends Modal {
  private nameMode: NameMode = "auto";
  private selectedBook: BibleBook | null = null;
  private filter = "";

  private bodyEl!: HTMLElement;
  private autoLabelEl!: HTMLElement;
  private beobachter: ResizeObserver | null = null;

  constructor(
    app: App,
    private readonly currentBook: BibleBook | null,
    private readonly currentChapter: number | null,
    /**
     * Der Vers ist optional: aus dem Raster kommt keiner, aus dem Suchfeld
     * schon. „1mo 49:14“ und Eingabetaste landete before bei Vers 1 — die
     * Omnibox der Ansicht kann es laengst, und zwei Eingabefelder fuer
     * dieselbe Sache sollten sich nicht verschieden verhalten.
     */
    private readonly onSelect: (book: BibleBook, chapter: number, verse: number | null) => void,
  ) {
    super(app);
  }

  override onOpen(): void {
    const { contentEl, modalEl } = this;
    modalEl.addClass("bsc-picker-modal");
    contentEl.empty();

    const header = contentEl.createDiv({ cls: "bsc-picker-top" });

    const searchInput = header.createEl("input", {
      cls: "bsc-picker-search",
      attr: { type: "text", placeholder: "Buch oder Stelle filtern …  z. B. 1mo · mat 24 · psalm" },
    });

    const toggleGroup = header.createDiv({ cls: "bsc-seg" });
    const autoButton = toggleGroup.createEl("button", { text: "Auto " });
    this.autoLabelEl = autoButton.createSpan({ cls: "bsc-seg-auto" });
    const fullButton = toggleGroup.createEl("button", { text: "Volle Namen" });
    const shortButton = toggleGroup.createEl("button", { text: "Kurznamen" });

    const setMode = (modus: NameMode) => {
      this.nameMode = modus;
      for (const [button, m] of [
        [autoButton, "auto"],
        [fullButton, "full"],
        [shortButton, "short"],
      ] as [HTMLElement, NameMode][]) {
        button.toggleClass("is-active", this.nameMode === m);
      }
      this.redraw();
    };
    autoButton.onclick = () => setMode("auto");
    fullButton.onclick = () => setMode("full");
    shortButton.onclick = () => setMode("short");
    autoButton.addClass("is-active");

    this.bodyEl = contentEl.createDiv({ cls: "bsc-picker-scroll" });

    searchInput.addEventListener("input", () => {
      this.filter = searchInput.value;
      // "1mo 3" soll direkt ins Kapitelraster des Buches führen.
      const reference = parseReference(this.filter);
      const hasChapterPart = /\d/.test(this.filter.trim().replace(/^\D+/, ""));
      this.selectedBook = reference && hasChapterPart ? reference.book : null;
      this.redraw();
    });

    searchInput.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      const reference = parseReference(searchInput.value);
      if (reference) {
        this.onSelect(reference.book, reference.chapter, reference.startVerse);
        this.close();
        return;
      }
      // Ohne Kapitelangabe: erstes passendes Buch öffnen.
      const book = findBook(searchInput.value);
      if (book) {
        this.selectedBook = book;
        this.redraw();
      }
    });

    this.draw();
    window.setTimeout(() => searchInput.focus(), 0);

    // Der verfügbare Platz entscheidet über die Namensform. Der Beobachter
    // wird in einem Feld gehalten — without festgehaltene Referenz kann er
    // eingesammelt werden und feuert dann nie.
    this.beobachter = new ResizeObserver(() => this.draw());
    this.beobachter.observe(modalEl);
  }

  override onClose(): void {
    this.beobachter?.disconnect();
    this.beobachter = null;
    this.contentEl.empty();
  }

  /** Kurznamen, sobald der Platz für volle Namen nicht mehr reicht. */
  private useShortNames(): boolean {
    if (this.nameMode === "short") return true;
    if (this.nameMode === "full") return false;
    return this.modalEl.getBoundingClientRect().width < 470;
  }

  /** Zeichnet, auch wenn sich die Kennung nicht geändert has. */
  private redraw(): void {
    this.zuletztKennung = null;
    this.draw();
  }

  private draw(): void {
    const short = this.useShortNames();
    this.autoLabelEl.setText(this.nameMode === "auto" ? `(${short ? "short" : "voll"})` : "");

    /*
     * Nur updated zeichnen, wenn sich wirklich etwas ändert — der Beobachter feuert
     * sonst bei jeder Pixeländerung und lässt das Raster flackern.
     *
     * Es war einmal ein Feld mehr, das nur noch auf Null/Nicht-Null geprüft
     * wurde, während der Vergleich allein an `kennung` hing. Drei Stellen
     * setzten mal das eine zurück, mal das andere, um dasselbe zu erreichen —
     * jede für sich plausibel, together keine Regel. `null` in
     * `zuletztKennung` heisst jetzt „noch nichts drawn, oder ausdrücklich
     * erzwungen“, und `redraw()` ist der eine Weg dorthin.
     */
    const kennung = `${short}|${this.filter}|${this.selectedBook?.number ?? ""}`;
    if (kennung === this.zuletztKennung) return;
    this.zuletztKennung = kennung;

    this.bodyEl.empty();
    this.bodyEl.style.setProperty("--bsc-cell-width", short ? "62px" : "118px");

    if (this.selectedBook) {
      this.drawChapter(this.selectedBook);
    } else {
      this.drawBooks(short);
    }
  }

  private zuletztKennung: string | null = null;

  private drawBooks(short: boolean): void {
    const searchTerm = normalizeBookKey(this.filter);
    const fits = (book: BibleBook) =>
      !searchTerm ||
      normalizeBookKey(book.name).includes(searchTerm) ||
      normalizeBookKey(book.shortName).includes(searchTerm) ||
      book.abbreviations.some((a) => normalizeBookKey(a).startsWith(searchTerm));

    let foundSomething = false;
    for (const teil of ["OT", "NT"] as const) {
      const books = BIBLE_BOOKS.filter((b) => b.testament === teil && fits(b));
      if (books.length === 0) continue;
      foundSomething = true;

      this.bodyEl.createDiv({ cls: "bsc-testament", text: TESTAMENT_LABELS[teil] });
      const raster = this.bodyEl.createDiv({ cls: "bsc-book-grid" });

      for (const book of books) {
        const zelle = raster.createEl("button", {
          cls: "bsc-book-cell",
          text: short ? book.shortName : book.name,
          attr: {
            "data-category": book.category,
            "aria-label": `${book.name} · ${book.chapters} Kapitel`,
          },
        });
        if (this.currentBook?.number === book.number) zelle.addClass("is-active");
        zelle.onclick = () => {
          // Einkapitel-Bücher brauchen keine zweite Auswahl.
          if (book.chapters === 1) {
            this.onSelect(book, 1, null);
            this.close();
            return;
          }
          this.selectedBook = book;
          this.redraw();
        };
      }
    }

    if (!foundSomething) {
      this.bodyEl.createDiv({
        cls: "bsc-leer",
        text: `Kein Buch gefunden für „${this.filter}“`,
      });
    }
  }

  private drawChapter(book: BibleBook): void {
    const back = this.bodyEl.createEl("button", { cls: "bsc-picker-back" });
    setIcon(back.createSpan(), "chevron-left");
    back.createSpan({ text: "Alle Bücher" });
    back.onclick = () => {
      this.selectedBook = null;
      this.redraw();
    };

    this.bodyEl.createDiv({
      cls: "bsc-testament",
      text: `${book.name} · ${book.chapters} Kapitel`,
    });

    const raster = this.bodyEl.createDiv({ cls: "bsc-chapter-grid" });
    for (let chapter = 1; chapter <= book.chapters; chapter++) {
      const zelle = raster.createEl("button", {
        cls: "bsc-chapter-cell",
        text: String(chapter),
      });
      if (this.currentBook?.number === book.number && this.currentChapter === chapter) {
        zelle.addClass("is-active");
      }
      zelle.onclick = () => {
        this.onSelect(book, chapter, null);
        this.close();
      };
    }
  }
}
