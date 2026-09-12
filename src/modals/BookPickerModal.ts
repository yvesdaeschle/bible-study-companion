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
  private gewaehltesBuch: BibleBook | null = null;
  private filter = "";

  private bodyEl!: HTMLElement;
  private autoLabelEl!: HTMLElement;
  private beobachter: ResizeObserver | null = null;

  constructor(
    app: App,
    private readonly aktuellesBuch: BibleBook | null,
    private readonly aktuellesKapitel: number | null,
    /**
     * Der Vers ist optional: aus dem Raster kommt keiner, aus dem Suchfeld
     * schon. „1mo 49:14“ und Eingabetaste landete before bei Vers 1 — die
     * Omnibox der Ansicht kann es laengst, und zwei Eingabefelder fuer
     * dieselbe Sache sollten sich nicht verschieden verhalten.
     */
    private readonly beiAuswahl: (book: BibleBook, chapter: number, verse: number | null) => void,
  ) {
    super(app);
  }

  override onOpen(): void {
    const { contentEl, modalEl } = this;
    modalEl.addClass("bsc-picker-modal");
    contentEl.empty();

    const header = contentEl.createDiv({ cls: "bsc-picker-top" });

    const suche = header.createEl("input", {
      cls: "bsc-picker-search",
      attr: { type: "text", placeholder: "Buch oder Stelle filtern …  z. B. 1mo · mat 24 · psalm" },
    });

    const umschalter = header.createDiv({ cls: "bsc-seg" });
    const autoKnopf = umschalter.createEl("button", { text: "Auto " });
    this.autoLabelEl = autoKnopf.createSpan({ cls: "bsc-seg-auto" });
    const vollKnopf = umschalter.createEl("button", { text: "Volle Namen" });
    const kurzKnopf = umschalter.createEl("button", { text: "Kurznamen" });

    const setMode = (modus: NameMode) => {
      this.nameMode = modus;
      for (const [button, m] of [
        [autoKnopf, "auto"],
        [vollKnopf, "full"],
        [kurzKnopf, "short"],
      ] as [HTMLElement, NameMode][]) {
        button.toggleClass("is-active", this.nameMode === m);
      }
      this.redraw();
    };
    autoKnopf.onclick = () => setMode("auto");
    vollKnopf.onclick = () => setMode("full");
    kurzKnopf.onclick = () => setMode("short");
    autoKnopf.addClass("is-active");

    this.bodyEl = contentEl.createDiv({ cls: "bsc-picker-scroll" });

    suche.addEventListener("input", () => {
      this.filter = suche.value;
      // "1mo 3" soll direkt ins Kapitelraster des Buches führen.
      const reference = parseReference(this.filter);
      const hatKapitelangabe = /\d/.test(this.filter.trim().replace(/^\D+/, ""));
      this.gewaehltesBuch = reference && hatKapitelangabe ? reference.book : null;
      this.redraw();
    });

    suche.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      const reference = parseReference(suche.value);
      if (reference) {
        this.beiAuswahl(reference.book, reference.chapter, reference.startVerse);
        this.close();
        return;
      }
      // Ohne Kapitelangabe: erstes passendes Buch öffnen.
      const book = findBook(suche.value);
      if (book) {
        this.gewaehltesBuch = book;
        this.redraw();
      }
    });

    this.draw();
    window.setTimeout(() => suche.focus(), 0);

    // Der verfügbare Platz entscheidet über die Namensform. Der Beobachter
    // wird in einem Feld gehalten — ohne festgehaltene Referenz kann er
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
  private nutzeKurznamen(): boolean {
    if (this.nameMode === "short") return true;
    if (this.nameMode === "full") return false;
    return this.modalEl.getBoundingClientRect().width < 470;
  }

  /** Zeichnet, auch wenn sich die Kennung nicht geändert hat. */
  private redraw(): void {
    this.zuletztKennung = null;
    this.draw();
  }

  private draw(): void {
    const short = this.nutzeKurznamen();
    this.autoLabelEl.setText(this.nameMode === "auto" ? `(${short ? "short" : "voll"})` : "");

    /*
     * Nur updated zeichnen, wenn sich wirklich etwas ändert — der Beobachter feuert
     * sonst bei jeder Pixeländerung und lässt das Raster flackern.
     *
     * Es war einmal ein Feld mehr, das nur noch auf Null/Nicht-Null geprüft
     * wurde, während der Vergleich allein an `kennung` hing. Drei Stellen
     * setzten mal das eine zurück, mal das andere, um dasselbe zu erreichen —
     * jede für sich plausibel, zusammen keine Regel. `null` in
     * `zuletztKennung` heisst jetzt „noch nichts gezeichnet, oder ausdrücklich
     * erzwungen“, und `redraw()` ist der eine Weg dorthin.
     */
    const kennung = `${short}|${this.filter}|${this.gewaehltesBuch?.number ?? ""}`;
    if (kennung === this.zuletztKennung) return;
    this.zuletztKennung = kennung;

    this.bodyEl.empty();
    this.bodyEl.style.setProperty("--bsc-cell-width", short ? "62px" : "118px");

    if (this.gewaehltesBuch) {
      this.drawChapter(this.gewaehltesBuch);
    } else {
      this.zeichneBuecher(short);
    }
  }

  private zuletztKennung: string | null = null;

  private zeichneBuecher(short: boolean): void {
    const suchbegriff = normalizeBookKey(this.filter);
    const fits = (book: BibleBook) =>
      !suchbegriff ||
      normalizeBookKey(book.name).includes(suchbegriff) ||
      normalizeBookKey(book.shortName).includes(suchbegriff) ||
      book.abbreviations.some((a) => normalizeBookKey(a).startsWith(suchbegriff));

    let etwasGefunden = false;
    for (const teil of ["OT", "NT"] as const) {
      const buecher = BIBLE_BOOKS.filter((b) => b.testament === teil && fits(b));
      if (buecher.length === 0) continue;
      etwasGefunden = true;

      this.bodyEl.createDiv({ cls: "bsc-testament", text: TESTAMENT_LABELS[teil] });
      const raster = this.bodyEl.createDiv({ cls: "bsc-book-grid" });

      for (const book of buecher) {
        const zelle = raster.createEl("button", {
          cls: "bsc-book-cell",
          text: short ? book.shortName : book.name,
          attr: {
            "data-category": book.category,
            "aria-label": `${book.name} · ${book.chapters} Kapitel`,
          },
        });
        if (this.aktuellesBuch?.number === book.number) zelle.addClass("is-active");
        zelle.onclick = () => {
          // Einkapitel-Bücher brauchen keine zweite Auswahl.
          if (book.chapters === 1) {
            this.beiAuswahl(book, 1, null);
            this.close();
            return;
          }
          this.gewaehltesBuch = book;
          this.redraw();
        };
      }
    }

    if (!etwasGefunden) {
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
      this.gewaehltesBuch = null;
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
      if (this.aktuellesBuch?.number === book.number && this.aktuellesKapitel === chapter) {
        zelle.addClass("is-active");
      }
      zelle.onclick = () => {
        this.beiAuswahl(book, chapter, null);
        this.close();
      };
    }
  }
}
