import { App, Modal, setIcon } from "obsidian";
import type { BibleBook } from "../core/types";
import { BIBLE_BOOKS } from "../data/bibleBooks";
import { findBook, normalizeBookKey, parseReference } from "../core/referenceParser";
import { TESTAMENT_LABELS } from "../core/chapterViewModel";
/**
 * Book and chapter picker in the style of JW Library.
 *
 * The books are separated into the Hebrew-Aramaic and the Christian Greek
 * Scriptures. When space is tight the grid switches to short names — measured
 * against the space actually available, not the window size. A choice between
 * full and short names used to sit beside the search; the automatic one was
 * always right, and the switch is gone.
 */
export class BookPickerModal extends Modal {
  private selectedBook: BibleBook | null = null;
  private filter = "";

  private bodyEl!: HTMLElement;
  private searchInputEl?: HTMLInputElement;
  private observer: ResizeObserver | null = null;
  private cachedModalWidth: number | null = null;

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
      attr: {
        type: "text",
        placeholder: "Buch oder Stelle filtern …  z. B. 1mo · mat 24 · psalm",
        "aria-label": "Buch oder Bibelstelle filtern",
      },
    });
    this.searchInputEl = searchInput;

    this.bodyEl = contentEl.createDiv({ cls: "bsc-picker-scroll" });

    searchInput.addEventListener("input", () => {
      this.filter = searchInput.value;
      // "1mo 3" should lead straight into the book's chapter grid.
      const reference = parseReference(this.filter);
      const hasChapterPart = /\d/.test(this.filter.trim().replace(/^\D+/, ""));
      this.selectedBook = reference && hasChapterPart ? reference.book : null;
      this.filterChapter = this.selectedBook ? reference!.chapter : null;
      this.redraw();
    });

    searchInput.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      /*
       * Without this the same key press is not over when the modal closes:
       * Obsidian hands the focus back to the title button in the header, the
       * browser then sends the press's `click` there, and the picker opened
       * again at once. The next click on the page only closed it — it looked
       * like the first click after the picker was swallowed.
       */
      event.preventDefault();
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

    // The grids answer the arrow keys, Home and End.
    this.bodyEl.addEventListener("keydown", (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target?.matches?.(".bsc-book-cell, .bsc-chapter-cell")) return;
      const cells = Array.from(this.bodyEl.querySelectorAll<HTMLElement>(".bsc-book-cell, .bsc-chapter-cell"));
      const next = gridNeighbour(cells, target, event.key);
      // ↑ from the first row goes back to the filter it came from.
      if (!next && event.key === "ArrowUp") {
        event.preventDefault();
        this.searchInputEl?.focus();
        return;
      }
      if (!next) return;
      event.preventDefault();
      rove(cells, next);
      next.focus();
    });
    // ↓ in the filter leads into the grid.
    searchInput.addEventListener("keydown", (event: KeyboardEvent) => {
      if (event.key !== "ArrowDown") return;
      // To the grid's tab stop: the book or chapter in view, or the one the filter names.
      const cells = this.cells();
      const stop = cells.find((cell) => cell.getAttribute("tabindex") === "0") ?? cells[0];
      if (!stop) return;
      event.preventDefault();
      stop.focus();
    });

    this.draw();
    window.setTimeout(() => searchInput.focus(), 0);

    // The available space decides the name form. The observer is held in a
    // field — without a retained reference it can be collected and then never
    // fires.
    this.observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry?.contentRect) {
        this.cachedModalWidth = entry.contentRect.width;
      }
      this.draw();
    });
    this.observer.observe(modalEl);
  }

  override onClose(): void {
    this.observer?.disconnect();
    this.observer = null;
    this.cachedModalWidth = null;
    this.contentEl.empty();
  }

  /** The chapter a filter such as „ps 23“ names: the chapter grid's tab stop. */
  private filterChapter: number | null = null;

  /** Short names as soon as there is no longer room for full ones. */
  private useShortNames(): boolean {
    const width = this.cachedModalWidth ?? this.modalEl.getBoundingClientRect().width;
    return width < 470;
  }

  /** Draws even when the signature has not changed. */
  private redraw(): void {
    this.lastSignature = null;
    this.draw();
  }

  private draw(): void {
    const short = this.useShortNames();
    if (this.searchInputEl) {
      this.searchInputEl.placeholder = short
        ? "Buch oder Stelle filtern …"
        : "Buch oder Stelle filtern …  z. B. 1mo · mat 24 · psalm";
    }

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
    const signature = `${short}|${this.filter}|${this.selectedBook?.number ?? ""}`;
    if (signature === this.lastSignature) return;
    this.lastSignature = signature;

    this.bodyEl.empty();
    this.bodyEl.style.setProperty("--bsc-cell-width", short ? "62px" : "118px");

    if (this.selectedBook) {
      this.drawChapter(this.selectedBook);
    } else {
      this.drawBooks(short);
    }
  }

  private lastSignature: string | null = null;

  private drawBooks(short: boolean): void {
    const searchTerm = normalizeBookKey(this.filter);
    const fits = (book: BibleBook) =>
      !searchTerm ||
      normalizeBookKey(book.name).includes(searchTerm) ||
      normalizeBookKey(book.shortName).includes(searchTerm) ||
      book.abbreviations.some((a) => normalizeBookKey(a).startsWith(searchTerm));

    let foundSomething = false;
    for (const part of ["OT", "NT"] as const) {
      const books = BIBLE_BOOKS.filter((b) => b.testament === part && fits(b));
      if (books.length === 0) continue;
      foundSomething = true;

      this.bodyEl.createEl("h2", { cls: "bsc-testament", text: TESTAMENT_LABELS[part] });
      const grid = this.bodyEl.createDiv({ cls: "bsc-book-grid" });

      for (const book of books) {
        const cell = grid.createEl("button", {
          cls: "bsc-book-cell",
          text: short ? book.shortName : book.name,
          attr: {
            "data-category": book.category,
            "data-book": String(book.number),
            "aria-label": `${book.name} · ${book.chapters} Kapitel`,
          },
        });
        if (this.currentBook?.number === book.number) {
          cell.addClass("is-active");
          cell.setAttribute("aria-current", "true");
        }
        cell.onclick = () => {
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
        cls: "bsc-empty",
        text: `Kein Buch gefunden für „${this.filter}“. Ein Buchname oder eine Abkürzung wie „1mo“ oder „mat 24“ findet es.`,
      });
      return;
    }
    rove(this.cells());
  }

  /** The grid's cells in reading order. */
  private cells(): HTMLElement[] {
    return Array.from(this.bodyEl.querySelectorAll<HTMLElement>(".bsc-book-cell, .bsc-chapter-cell"));
  }

  /**
   * Esc in a book's chapters goes back to the books, as „Alle Bücher“ does; only
   * on the books does it close the picker. Obsidian's modal answers Esc in
   * `onEscapeKey` (since 1.x, not in the typings): a handler registered in the
   * modal's scope comes after its own and never ran.
   */
  onEscapeKey(event?: KeyboardEvent): void {
    if (this.selectedBook) {
      event?.preventDefault();
      this.showAllBooks();
      return;
    }
    // Obsidian's own takes the event (it skips one already handled).
    const base = (Modal.prototype as unknown as { onEscapeKey?: (event: KeyboardEvent) => void }).onEscapeKey;
    if (base && event) base.call(this, event);
    else this.close();
  }

  /** Back from a book's chapters to all books, with the focus on the book that was open. */
  private showAllBooks(): void {
    const from = this.selectedBook;
    // The filter that led here („ps 23“) names no book on its own; it goes too.
    this.selectedBook = null;
    this.filterChapter = null;
    this.filter = "";
    if (this.searchInputEl) this.searchInputEl.value = "";
    this.redraw();
    const cell = from
      ? Array.from(this.bodyEl.querySelectorAll<HTMLElement>(".bsc-book-cell")).find((c) => c.getAttribute("data-book") === String(from.number))
      : undefined;
    if (cell) {
      rove(this.cells(), cell);
      cell.focus();
    }
  }

  private drawChapter(book: BibleBook): void {
    // The way back and the book's name stay in sight above 150 chapters.
    const head = this.bodyEl.createDiv({ cls: "bsc-chapter-head" });
    const back = head.createEl("button", { cls: "bsc-picker-back" });
    setIcon(back.createSpan(), "chevron-left");
    back.createSpan({ text: "Alle Bücher" });
    back.onclick = () => this.showAllBooks();

    head.createEl("h2", {
      cls: "bsc-testament",
      text: `${book.name} · ${book.chapters} Kapitel`,
    });

    const grid = this.bodyEl.createDiv({ cls: "bsc-chapter-grid" });
    for (let chapter = 1; chapter <= book.chapters; chapter++) {
      const cell = grid.createEl("button", {
        cls: "bsc-chapter-cell",
        text: String(chapter),
        attr: {
          "aria-label": `${book.name} Kapitel ${chapter}`,
        },
      });
      if (this.currentBook?.number === book.number && this.currentChapter === chapter) {
        cell.addClass("is-active");
        cell.setAttribute("aria-current", "true");
        // Psalm 119 sits below the fold of 150 chapters: bring it into the middle,
        // not to the bottom edge, so the rows around it show too.
        window.setTimeout(() => cell.scrollIntoView?.({ block: "center" }), 0);
      }
      cell.onclick = () => {
        this.onSelect(book, chapter, null);
        this.close();
      };
    }
    const cells = this.cells();
    rove(cells, this.filterChapter ? cells[this.filterChapter - 1] : undefined);
  }
}

/**
 * One cell of a grid in the tab order, as in the tab strip: `to`, or else the
 * current one (`aria-current`), or else the first. The arrows move between them;
 * 66 books or 150 chapters were otherwise as many Tab stops.
 */
function rove(cells: HTMLElement[], to?: HTMLElement): void {
  const stop = to ?? cells.find((cell) => cell.getAttribute("aria-current") === "true") ?? cells[0];
  for (const cell of cells) cell.setAttribute("tabindex", cell === stop ? "0" : "-1");
}

/**
 * The cell an arrow key leads to in a grid of buttons laid out in rows: ←/→ the
 * neighbour in reading order, ↑/↓ the nearest cell in the row above or below
 * (the books stand in several grids, one per group), Home/End the first and
 * last. Null for any other key or where there is nothing further.
 */
export function gridNeighbour(cells: HTMLElement[], from: HTMLElement, key: string): HTMLElement | null {
  const at = cells.indexOf(from);
  if (at < 0) return null;
  if (key === "ArrowRight") return cells[at + 1] ?? null;
  if (key === "ArrowLeft") return cells[at - 1] ?? null;
  if (key === "Home") return cells[0] ?? null;
  if (key === "End") return cells[cells.length - 1] ?? null;
  if (key !== "ArrowDown" && key !== "ArrowUp") return null;
  const box = (el: HTMLElement) => el.getBoundingClientRect();
  const here = box(from);
  const down = key === "ArrowDown";
  const rows = cells
    .map((cell) => ({ cell, rect: box(cell) }))
    .filter(({ rect }) => (down ? rect.top > here.top + 2 : rect.top < here.top - 2));
  if (rows.length === 0) return null;
  const rowTop = down ? Math.min(...rows.map((r) => r.rect.top)) : Math.max(...rows.map((r) => r.rect.top));
  const row = rows.filter(({ rect }) => Math.abs(rect.top - rowTop) <= 2);
  const centre = here.left + here.width / 2;
  row.sort((a, b) => Math.abs(a.rect.left + a.rect.width / 2 - centre) - Math.abs(b.rect.left + b.rect.width / 2 - centre));
  return row[0].cell;
}
