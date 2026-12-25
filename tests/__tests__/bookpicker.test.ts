import { describe, it, expect, beforeEach } from "vitest";
import { BookPickerModal, gridNeighbour } from "../../src/modals/BookPickerModal";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { El } from "./support/fakedom";

/**
 * The book and chapter grid, at the place where it decides something.
 *
 * No verse comes from the grid — there is only book and chapter there. From
 * the search field there is: „1mo 49:14“ plus Enter is a complete reference.
 * `onSelect(reference.book, reference.chapter)` dropped the verse and the jump
 * landed on verse 1 — while the same view's omnibox had long handled it. Two
 * input fields for the same thing, behaving differently.
 */

// The grid holds a ResizeObserver in a field; there is none in the Node run.
(globalThis as any).ResizeObserver ??= class {
  observe() {}
  disconnect() {}
};

function openPicker() {
  const selected: [string, number, number | null][] = [];
  const modal = new BookPickerModal(
    {} as never,
    BIBLE_BOOKS[0],
    1,
    (book, chapter, verse) => selected.push([book.shortName, chapter, verse]),
  );
  modal.open();
  return { modal, selected };
}

/** The first element in the tree that `fits` matches. */
function finde(el: El, fits: (e: El) => boolean): El | null {
  if (fits(el)) return el;
  for (const kind of el.children) {
    const match = finde(kind, fits);
    if (match) return match;
  }
  return null;
}

function searchField(modal: BookPickerModal): El {
  const root = (modal as unknown as { contentEl: El }).contentEl;
  return finde(root, (e) => e.cls.includes("bsc-picker-search"))!;
}

function typeAndConfirm(modal: BookPickerModal, value: string) {
  const field = searchField(modal);
  field.value = value;
  field.fire("input");
  field.fire("keydown", { key: "Enter" });
}

describe("BookPickerModal — Enter in the search field", () => {
  beforeEach(() => { (globalThis as any).__openModals = []; });

  it("takes the verse along instead of landing on verse 1", () => {
    const { modal, selected } = openPicker();
    typeAndConfirm(modal, "1mo 49:14");
    expect(selected).toEqual([["1Mo", 49, 14]]);
  });

  it("for a range the first verse counts too", () => {
    const { modal, selected } = openPicker();
    typeAndConfirm(modal, "mt 24:14-15");
    expect(selected).toEqual([["Mt", 24, 14]]);
  });

  it("with no verse given it stays the chapter", () => {
    const { modal, selected } = openPicker();
    typeAndConfirm(modal, "psalm 23");
    expect(selected).toEqual([["Ps", 23, null]]);
  });

  it("for a single-chapter book the number is the verse", () => {
    const { modal, selected } = openPicker();
    typeAndConfirm(modal, "judas 5");
    expect(selected).toEqual([["Jud", 1, 5]]);
  });

  it("keeps the key press from reaching the button that gets the focus back", () => {
    const { modal } = openPicker();
    const field = searchField(modal);
    field.value = "joh 4";
    field.fire("input");
    let prevented = false;
    field.fire("keydown", { key: "Enter", preventDefault: () => { prevented = true; } });
    // Otherwise the same Enter clicks the header's title button and the picker reopens.
    expect(prevented).toBe(true);
  });

  it("a bare book name selects nothing but opens the chapter grid", () => {
    const { modal, selected } = openPicker();
    typeAndConfirm(modal, "matthäus");
    expect(selected).toEqual([]);
  });
});

/*
 * In the harness `getBoundingClientRect()` reports width 0, so `useShortNames()`
 * falls back to `innerWidth` (1200 px) — the cells carry full names wrapped in
 * `.bsc-book-cell-label` (so CSS ellipsis works inside flex cells).
 */
const hasClass = (e: El, cls: string) => e.cls.split(/\s+/).includes(cls);
const cellLabel = (e: El) => finde(e, (c) => hasClass(c, "bsc-book-cell-label"))?.text ?? e.text;

describe("BookPickerModal — choosing in the grid", () => {
  beforeEach(() => { (globalThis as any).__openModals = []; });

  it("returns book and chapter with no verse", () => {
    const { modal, selected } = openPicker();
    const root = (modal as unknown as { contentEl: El }).contentEl;

    const mose = finde(root, (e) => hasClass(e, "bsc-book-cell") && cellLabel(e) === "1. Mose")!;
    (mose.onclick as () => void)();

    const chapter49 = finde(root, (e) => hasClass(e, "bsc-chapter-cell") && e.text === "49")!;
    (chapter49.onclick as () => void)();

    expect(selected).toEqual([["1Mo", 49, null]]);
  });

  it("a single-chapter book needs no second choice", () => {
    const { modal, selected } = openPicker();
    const root = (modal as unknown as { contentEl: El }).contentEl;
    const obadja = finde(root, (e) => hasClass(e, "bsc-book-cell") && cellLabel(e) === "Obadja")!;
    (obadja.onclick as () => void)();

    expect(selected).toEqual([["Ob", 1, null]]);
  });
});

describe("BookPickerModal — critique 4.4", () => {
  beforeEach(() => { (globalThis as any).__openModals = []; });
  const root = (modal: BookPickerModal) => (modal as unknown as { contentEl: El }).contentEl;
  const all = (el: El, fits: (e: El) => boolean): El[] => [...(fits(el) ? [el] : []), ...el.children.flatMap((k) => all(k, fits))];

  it("„Alle Bücher“ also forgets the filter that led into the chapter grid", () => {
    const { modal } = openPicker();
    const field = searchField(modal);
    field.value = "ps 23";
    field.fire("input");
    (finde(root(modal), (e) => hasClass(e, "bsc-picker-back")) as any).onclick();
    expect(field.value).toBe("");
    expect(all(root(modal), (e) => hasClass(e, "bsc-book-cell")).length).toBe(66);
  });

  it("Esc in the chapter grid goes back to the books; on the books it closes", () => {
    const { modal } = openPicker();
    const field = searchField(modal);
    field.value = "ps 23";
    field.fire("input");
    modal.onEscapeKey();
    expect(field.value).toBe("");
    expect(all(root(modal), (e) => hasClass(e, "bsc-book-cell")).length).toBe(66);
    expect((globalThis as any).__openModals).toContain(modal);
    modal.onEscapeKey();
    expect((globalThis as any).__openModals).not.toContain(modal);
  });
});

describe("BookPickerModal — critique 5.4", () => {
  beforeEach(() => { (globalThis as any).__openModals = []; });
  const root = (modal: BookPickerModal) => (modal as unknown as { contentEl: El }).contentEl;
  const all = (el: El, fits: (e: El) => boolean): El[] => [...(fits(el) ? [el] : []), ...el.children.flatMap((k) => all(k, fits))];
  const stops = (modal: BookPickerModal, cls: string) =>
    all(root(modal), (e) => hasClass(e, cls) && e.getAttribute("tabindex") === "0").map((e) => cellLabel(e));

  it("puts one book in the tab order, the book in view, not all 66", () => {
    const modal = new BookPickerModal({} as never, BIBLE_BOOKS[42], 3, () => {});
    modal.open();
    expect(stops(modal, "bsc-book-cell")).toEqual([BIBLE_BOOKS[42].name]);
    expect(all(root(modal), (e) => hasClass(e, "bsc-book-cell") && e.getAttribute("tabindex") === "-1")).toHaveLength(65);
  });

  it("makes the chapter a filter names the chapter grid's tab stop", () => {
    const { modal } = openPicker();
    const field = searchField(modal);
    field.value = "ps 23";
    field.fire("input");
    expect(stops(modal, "bsc-chapter-cell")).toEqual(["23"]);
  });

  it("goes back to the filter with ↑ from the grid's first row", () => {
    const { modal } = openPicker();
    const panel = finde(root(modal), (e) => e.cls.includes("bsc-picker-scroll"))!;
    const first = finde(root(modal), (e) => e.cls.includes("bsc-book-cell"))!;
    let focused = false;
    (searchField(modal) as any).focus = () => { focused = true; };
    (panel as any).querySelectorAll = () => [first];
    panel.fire("keydown", { key: "ArrowUp", target: first, preventDefault() {} });
    expect(focused).toBe(true);
  });

  it("says how to find a book when the filter finds none", () => {
    const { modal } = openPicker();
    const field = searchField(modal);
    field.value = "xyzq";
    field.fire("input");
    expect(finde(root(modal), (e) => e.cls.includes("bsc-empty"))?.text).toMatch(/Abkürzung wie „1mo“/);
  });
});

describe("gridNeighbour — arrow keys in the picker's grids", () => {
  const cell = (left: number, top: number) => ({ getBoundingClientRect: () => ({ left, top, width: 40, height: 40 }) }) as unknown as HTMLElement;
  // Two rows of three, then a second grid (another book group) with two.
  const cells = [cell(0, 0), cell(50, 0), cell(100, 0), cell(0, 50), cell(50, 50), cell(100, 50), cell(0, 120), cell(50, 120)];

  it("moves along the reading order with ← and →", () => {
    expect(gridNeighbour(cells, cells[2], "ArrowRight")).toBe(cells[3]);
    expect(gridNeighbour(cells, cells[0], "ArrowLeft")).toBeNull();
  });

  it("moves to the nearest cell of the row below or above, across grids", () => {
    expect(gridNeighbour(cells, cells[1], "ArrowDown")).toBe(cells[4]);
    expect(gridNeighbour(cells, cells[5], "ArrowDown")).toBe(cells[7]);
    expect(gridNeighbour(cells, cells[7], "ArrowUp")).toBe(cells[4]);
    expect(gridNeighbour(cells, cells[1], "ArrowUp")).toBeNull();
  });

  it("goes to the ends with Home and End and ignores other keys", () => {
    expect(gridNeighbour(cells, cells[4], "Home")).toBe(cells[0]);
    expect(gridNeighbour(cells, cells[4], "End")).toBe(cells[7]);
    expect(gridNeighbour(cells, cells[4], "Enter")).toBeNull();
  });
});
