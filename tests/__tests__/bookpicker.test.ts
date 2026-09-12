import { describe, it, expect, beforeEach } from "vitest";
import { BookPickerModal } from "../../src/modals/BookPickerModal";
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

function openModal() {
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

describe("BookPickerModal — Eingabetaste im Suchfeld", () => {
  beforeEach(() => { (globalThis as any).__openModals = []; });

  it("nimmt den Vers mit, statt bei Vers 1 zu landen", () => {
    const { modal, selected } = openModal();
    typeAndConfirm(modal, "1mo 49:14");
    expect(selected).toEqual([["1Mo", 49, 14]]);
  });

  it("auch bei einem Bereich zählt der Anfangsvers", () => {
    const { modal, selected } = openModal();
    typeAndConfirm(modal, "mt 24:14-15");
    expect(selected).toEqual([["Mt", 24, 14]]);
  });

  it("ohne Versangabe bleibt es beim Kapitel", () => {
    const { modal, selected } = openModal();
    typeAndConfirm(modal, "psalm 23");
    expect(selected).toEqual([["Ps", 23, null]]);
  });

  it("bei einem Einkapitel-Buch ist die Zahl der Vers", () => {
    const { modal, selected } = openModal();
    typeAndConfirm(modal, "judas 5");
    expect(selected).toEqual([["Jud", 1, 5]]);
  });

  it("ein blosser Buchname wählt nichts aus, sondern öffnet das Kapitelraster", () => {
    const { modal, selected } = openModal();
    typeAndConfirm(modal, "matthäus");
    expect(selected).toEqual([]);
  });
});

/*
 * In the harness `getBoundingClientRect()` reports width 0, and below 470 px
 * the grid switches to short names — so the cells carry „1Mo" and „Ob", not the
 * full names.
 */
describe("BookPickerModal — Auswahl im Raster", () => {
  beforeEach(() => { (globalThis as any).__openModals = []; });

  it("liefert Buch und Kapitel ohne Vers", () => {
    const { modal, selected } = openModal();
    const root = (modal as unknown as { contentEl: El }).contentEl;

    const mose = finde(root, (e) => e.cls.includes("bsc-book-cell") && e.text === "1Mo")!;
    (mose.onclick as () => void)();

    const chapter49 = finde(root, (e) => e.cls.includes("bsc-chapter-cell") && e.text === "49")!;
    (chapter49.onclick as () => void)();

    expect(selected).toEqual([["1Mo", 49, null]]);
  });

  it("ein Einkapitel-Buch braucht keine zweite Auswahl", () => {
    const { modal, selected } = openModal();
    const root = (modal as unknown as { contentEl: El }).contentEl;
    const obadja = finde(root, (e) => e.cls.includes("bsc-book-cell") && e.text === "Ob")!;
    (obadja.onclick as () => void)();

    expect(selected).toEqual([["Ob", 1, null]]);
  });
});
