import { describe, it, expect, beforeEach } from "vitest";
import { BookPickerModal } from "../../src/modals/BookPickerModal";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { El } from "./support/fakedom";

/**
 * Das Buch- und Kapitelraster an der Stelle, an der es etwas entscheidet.
 *
 * Aus dem Raster kommt kein Vers — dort gibt es nur Buch und Kapitel. Aus dem
 * Suchfeld schon: „1mo 49:14“ und Eingabetaste ist eine vollständige Stelle.
 * `beiAuswahl(reference.book, reference.chapter)` liess den Vers fallen, und der
 * Sprung landete bei Vers 1 — während die Omnibox derselben Ansicht es längst
 * konnte. Zwei Eingabefelder für dieselbe Sache, mit verschiedenem Verhalten.
 */

// Das Raster hält einen ResizeObserver in einem Feld; im Node-Lauf gibt es keinen.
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
    (buch, kapitel, vers) => selected.push([buch.shortName, kapitel, vers]),
  );
  modal.open();
  return { modal, selected };
}

/** Das erste Element im Baum, auf das `fits` zutrifft. */
function finde(el: El, fits: (e: El) => boolean): El | null {
  if (fits(el)) return el;
  for (const kind of el.children) {
    const treffer = finde(kind, fits);
    if (treffer) return treffer;
  }
  return null;
}

function suchfeld(modal: BookPickerModal): El {
  const root = (modal as unknown as { contentEl: El }).contentEl;
  return finde(root, (e) => e.cls.includes("bsc-picker-search"))!;
}

function tippeUndBestaetige(modal: BookPickerModal, wert: string) {
  const field = suchfeld(modal);
  field.value = wert;
  field.fire("input");
  field.fire("keydown", { key: "Enter" });
}

describe("BookPickerModal — Eingabetaste im Suchfeld", () => {
  beforeEach(() => { (globalThis as any).__offeneModals = []; });

  it("nimmt den Vers mit, statt bei Vers 1 zu landen", () => {
    const { modal, selected } = openModal();
    tippeUndBestaetige(modal, "1mo 49:14");
    expect(selected).toEqual([["1Mo", 49, 14]]);
  });

  it("auch bei einem Bereich zählt der Anfangsvers", () => {
    const { modal, selected } = openModal();
    tippeUndBestaetige(modal, "mt 24:14-15");
    expect(selected).toEqual([["Mt", 24, 14]]);
  });

  it("ohne Versangabe bleibt es beim Kapitel", () => {
    const { modal, selected } = openModal();
    tippeUndBestaetige(modal, "psalm 23");
    expect(selected).toEqual([["Ps", 23, null]]);
  });

  it("bei einem Einkapitel-Buch ist die Zahl der Vers", () => {
    const { modal, selected } = openModal();
    tippeUndBestaetige(modal, "judas 5");
    expect(selected).toEqual([["Jud", 1, 5]]);
  });

  it("ein blosser Buchname wählt nichts aus, sondern öffnet das Kapitelraster", () => {
    const { modal, selected } = openModal();
    tippeUndBestaetige(modal, "matthäus");
    expect(selected).toEqual([]);
  });
});

/*
 * Im Testharnisch meldet `getBoundingClientRect()` die Breite 0, und das Raster
 * schaltet unter 470 px auf Kurznamen um — die Zellen tragen also „1Mo" und
 * „Ob", nicht die vollen Namen.
 */
describe("BookPickerModal — Auswahl im Raster", () => {
  beforeEach(() => { (globalThis as any).__offeneModals = []; });

  it("liefert Buch und Kapitel ohne Vers", () => {
    const { modal, selected } = openModal();
    const root = (modal as unknown as { contentEl: El }).contentEl;

    const mose = finde(root, (e) => e.cls.includes("bsc-book-cell") && e.text === "1Mo")!;
    (mose.onclick as () => void)();

    const kapitel49 = finde(root, (e) => e.cls.includes("bsc-chapter-cell") && e.text === "49")!;
    (kapitel49.onclick as () => void)();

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
