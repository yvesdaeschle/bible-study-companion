import { App, Modal, setIcon } from "obsidian";
import type { BibleBook } from "../core/types";
import { BIBLE_BOOKS } from "../data/bibleBooks";
import { findBook, normalizeBookKey, parseReference } from "../core/referenceParser";
import { TESTAMENT_LABELS } from "../core/chapterViewModel";

/** How book names are displayed in the grid. */
export type NameMode = "auto" | "full" | "short";

/**
 * Book and chapter picker in the style of JW Library.
 *
 * The books are separated into the Hebrew-Aramaic and the Christian Greek
 * Scriptures. When space is tight the grid switches to short names — measured
 * against the space actually available, not the window size.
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
     * The verse is optional: none comes from the grid, but one does come from
     * the search field. „1mo 49:14“ plus Enter used to land on verse 1 — the
     * view's omnibox has long handled it, and two input fields for the same
     * thing should not behave differently.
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
      // "1mo 3" should lead straight into the book's chapter grid.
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
      // With no chapter given: open the first matching book.
      const book = findBook(searchInput.value);
      if (book) {
        this.selectedBook = book;
        this.redraw();
      }
    });

    this.draw();
    window.setTimeout(() => searchInput.focus(), 0);

    // The available space decides the name form. The observer is held in a
    // field — without a retained reference it can be collected and then never
    // fires.
    this.beobachter = new ResizeObserver(() => this.draw());
    this.beobachter.observe(modalEl);
  }

  override onClose(): void {
    this.beobachter?.disconnect();
    this.beobachter = null;
    this.contentEl.empty();
  }

  /** Short names as soon as there is no longer room for full ones. */
  private useShortNames(): boolean {
    if (this.nameMode === "short") return true;
    if (this.nameMode === "full") return false;
    return this.modalEl.getBoundingClientRect().width < 470;
  }

  /** Draws even when the signature has not changed. */
  private redraw(): void {
    this.zuletztKennung = null;
    this.draw();
  }

  private draw(): void {
    const short = this.useShortNames();
    this.autoLabelEl.setText(this.nameMode === "auto" ? `(${short ? "short" : "voll"})` : "");

    /*
     * Only redraw when something really changes — otherwise the observer fires
     * on every pixel change and makes the grid flicker.
     *
     * There used to be one field more, checked only for null/non-null while
     * the comparison hung on the signature alone. Three places reset sometimes
     * the one and sometimes the other to achieve the same thing — each
     * plausible on its own, together no rule at all. `null` now means "nothing
     * drawn yet, or explicitly forced", and `redraw()` is the one way there.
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
          // Single-chapter books need no second choice.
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
