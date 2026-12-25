import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { BibleReaderView } from "../../src/views/BibleReaderView";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { mergeSettings } from "../../src/core/settings";
import { El, fakeWindow } from "../__tests__/support/fakedom";
import { TFile } from "obsidian";
import { Menu } from "../__tests__/support/obsidian-stub";

/**
 * The note-count marker in the reader's left margin.
 *
 * It replaced a badge that sat under the verse number, inside that verse's
 * own row. Now that verses flow as continuous text there is no row to sit
 * in, so the marker lives apart — in `.bsc-note-gutter` — and this file is
 * about exactly that separation: which verses get a marker, that it never
 * nests inside the verse it marks, and that it survives a background note
 * count change without a full chapter redraw.
 */

const MOSE = BIBLE_BOOKS[0];
const PATH = "_System/Bibel/01 1. Mose/1. Mose 49.md";

const CHAPTER = [
  "# 1. Mose 49",
  "",
  "***",
  "",
  "###### 1",
  "Erster Vers.",
  "",
  "###### 2",
  "Zweiter Vers.",
  "",
  "###### 3",
  "Dritter Vers.",
  "",
].join("\n");

const settle = () => new Promise((r) => setTimeout(r, 20));

/*
 * The fake DOM lays nothing out, so every element would sit at top 0 and every
 * verse on one line. Here each verse number reports the line `lineOf` gives it.
 */
const realRect = El.prototype.getBoundingClientRect;
const realResizeObserver = (fakeWindow as any).ResizeObserver;
let lineOf: (verse: number) => number = (verse) => verse;
let layoutAvailable = true;
let resizeCallbacks: (() => void)[] = [];
beforeEach(() => {
  lineOf = (verse) => verse;
  layoutAvailable = true;
  resizeCallbacks = [];
  (fakeWindow as any).ResizeObserver = class {
    constructor(callback: () => void) {
      resizeCallbacks.push(() => callback());
    }
    observe() {}
    disconnect() {}
  };
  El.prototype.getBoundingClientRect = function (this: El) {
    if (!layoutAvailable && (this.hasClass("bsc-chapter") || this.hasClass("bsc-verse-num"))) {
      return { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 } as DOMRect;
    }
    if (this.hasClass("bsc-chapter")) {
      return { top: 0, left: 0, right: 640, bottom: 200, width: 640, height: 200 } as DOMRect;
    }
    if (!this.hasClass("bsc-verse-num")) return realRect.call(this);
    const top = lineOf(Number(this.text)) * 24;
    return { top, left: 0, right: 14, bottom: top + 16, width: 14, height: 16 } as DOMRect;
  };
});
afterAll(() => {
  El.prototype.getBoundingClientRect = realRect;
  if (realResizeObserver === undefined) delete (fakeWindow as any).ResizeObserver;
  else (fakeWindow as any).ResizeObserver = realResizeObserver;
});

function harness(counts: Record<number, number>) {
  const app: any = {
    vault: {
      on: () => ({}),
      getAbstractFileByPath: (p: string) => {
        if (p.normalize("NFC") !== PATH) return null;
        const file = new TFile();
        file.path = p;
        return file;
      },
      cachedRead: async () => CHAPTER,
    },
    metadataCache: { getFirstLinkpathDest: () => null },
    workspace: { requestSaveLayout: () => {} },
  };
  let onUpdateCb: (() => void) | null = null;
  const indexer: any = {
    countFor: (_book: unknown, _chapter: unknown, verse: number) => counts[verse] ?? 0,
    notesFor: () => [],
    chapterMentionsFor: () => [], mentionsFor: () => [],
    onUpdate: (cb: () => void) => {
      onUpdateCb = cb;
      return () => {
        onUpdateCb = null;
      };
    },
  };
  const media: any = { forVerse: () => [], resolve: () => null };
  const leaf: any = { app };
  const view = new BibleReaderView(
    leaf,
    {
      settings: () => mergeSettings(undefined),
      indexer,
      media,
      excludeFolder: async () => {},
    },
  );
  (view as any).app = app;
  return { view, fireIndexUpdate: () => onUpdateCb?.() };
}

/** Every element in the tree whose class list contains `cls`. */
function allWithClass(el: El, cls: string): El[] {
  const hit = el.cls.split(/\s+/).includes(cls) ? [el] : [];
  return [...hit, ...el.children.flatMap((child) => allWithClass(child, cls))];
}

describe("Reader — note markers in the margin", () => {
  it("marks only the verses that have notes", async () => {
    const { view } = harness({ 2: 3 });
    await view.onOpen();
    await view.gotoPosition(MOSE, 49, null);
    await settle();

    const gutter = allWithClass((view as any).bodyEl as El, "bsc-note-gutter")[0];
    const markers = allWithClass(gutter, "bsc-verse-badge");
    expect(markers, "exactly one marker, for the one verse with notes").toHaveLength(1);
    expect(markers[0].children.map((c) => c.text).join(""), "shows the note count").toContain("3");
  });

  it("draws no marker at all where no verse has notes", async () => {
    const { view } = harness({});
    await view.onOpen();
    await view.gotoPosition(MOSE, 49, null);
    await settle();

    const gutter = allWithClass((view as any).bodyEl as El, "bsc-note-gutter")[0];
    expect(allWithClass(gutter, "bsc-verse-badge")).toHaveLength(0);
  });

  it("remeasures gutter markers after chapter reflow and preserves positions when layout is unavailable", async () => {
    const { view } = harness({ 1: 1, 2: 1 });
    await view.onOpen();
    await view.gotoPosition(MOSE, 49, null);
    await settle();

    const body = (view as any).bodyEl as El;
    const chapter = allWithClass(body, "bsc-chapter")[0];
    const gutter = allWithClass(body, "bsc-note-gutter")[0];
    const positions = () => allWithClass(gutter, "bsc-gutter-cell").map((cell) => cell.style.top);
    const original = positions();
    expect(original).toEqual(["24px", "48px"]);

    layoutAvailable = false;
    (view as any).layoutNoteMarkers();
    await settle();
    expect(positions(), "invalid geometry does not collapse markers to the top").toEqual(original);

    layoutAvailable = true;
    lineOf = (verse) => verse + 4;
    resizeCallbacks.at(-1)?.();
    await settle();

    expect(allWithClass(body, "bsc-chapter")[0], "the chapter was not redrawn").toBe(chapter);
    expect(positions(), "the observer refreshed positions after text reflow").toEqual(["120px", "144px"]);
  });

  it("keeps the marker out of the verse it marks", async () => {
    const { view } = harness({ 2: 1 });
    await view.onOpen();
    await view.gotoPosition(MOSE, 49, null);
    await settle();

    const verses = allWithClass((view as any).bodyEl as El, "bsc-verse");
    for (const verse of verses) {
      expect(allWithClass(verse, "bsc-verse-badge"), "no marker nested in a verse").toHaveLength(0);
    }
  });

  it("activates its verse when tapped", async () => {
    const { view } = harness({ 2: 1 });
    await view.onOpen();
    await view.gotoPosition(MOSE, 49, null);
    await settle();

    const gutter = allWithClass((view as any).bodyEl as El, "bsc-note-gutter")[0];
    const marker = allWithClass(gutter, "bsc-verse-badge")[0];
    await marker.click();
    await settle();

    expect((view as any).activeVerse).toBe(2);
  });

  it("names what it counts in its label (this fake indexer holds mentions only)", async () => {
    const { view } = harness({ 1: 1, 2: 3 });
    await view.onOpen();
    await view.gotoPosition(MOSE, 49, null);
    await settle();

    const gutter = allWithClass((view as any).bodyEl as El, "bsc-note-gutter")[0];
    const labels = allWithClass(gutter, "bsc-verse-badge").map((m) => m.getAttribute("aria-label"));
    expect(labels).toEqual(["1 Erwähnung anzeigen", "3 Erwähnungen anzeigen"]);
  });

  it("draws one marker for verses that begin on the same line", async () => {
    const { view } = harness({ 1: 1, 2: 3 });
    lineOf = () => 1;
    await view.onOpen();
    await view.gotoPosition(MOSE, 49, null);
    await settle();

    const gutter = allWithClass((view as any).bodyEl as El, "bsc-note-gutter")[0];
    const markers = allWithClass(gutter, "bsc-verse-badge");
    expect(markers, "one marker, not two on top of each other").toHaveLength(1);
    expect(markers[0].children.map((c) => c.text).join("")).toContain("4");
    expect(markers[0].getAttribute("aria-label")).toBe("Vers 1, Vers 2: 4 Erwähnungen anzeigen");
  });

  it("underlines the numbers only of verses that share a marker", async () => {
    const { view } = harness({ 1: 1, 2: 3, 3: 1 });
    lineOf = (verse) => (verse < 3 ? 1 : 2);
    await view.onOpen();
    await view.gotoPosition(MOSE, 49, null);
    await settle();

    const nums = allWithClass((view as any).bodyEl as El, "bsc-verse-num");
    const marked = nums.filter((num) => num.cls.split(/\s+/).includes("shares-marker")).map((num) => num.text);
    expect(marked).toEqual(["1", "2"]);
  });

  it("leaves bold text inside a verse alone when it lays out the markers", async () => {
    const { view } = harness({ 1: 1, 2: 3, 3: 1 });
    lineOf = (verse) => (verse < 3 ? 1 : 2);
    await view.onOpen();
    await view.gotoPosition(MOSE, 49, null);
    await settle();

    // `has-study` means "this verse has material"; it once shared its name with
    // the shared-line underline and was wiped from every number here.
    const third = allWithClass((view as any).bodyEl as El, "bsc-verse-num").find((num) => num.text === "3")!;
    third.addClass("has-study");
    (view as any).layoutNoteMarkers();
    await settle();
    expect(third.cls.split(/\s+/)).toContain("has-study");
  });

  it("offers the verses of a shared line to choose from", async () => {
    const { view } = harness({ 1: 1, 2: 3 });
    lineOf = () => 1;
    await view.onOpen();
    await view.gotoPosition(MOSE, 49, null);
    await settle();

    let shown: Menu | null = null;
    const realShow = Menu.prototype.showAtPosition;
    Menu.prototype.showAtPosition = function (this: Menu, pos: { x: number; y: number }) {
      shown = this;
      return realShow.call(this, pos);
    };
    try {
      const gutter = allWithClass((view as any).bodyEl as El, "bsc-note-gutter")[0];
      await allWithClass(gutter, "bsc-verse-badge")[0].click();
    } finally {
      Menu.prototype.showAtPosition = realShow;
    }

    const items = (shown as Menu | null)?.items ?? [];
    expect(items.map((item) => item.title)).toEqual(["Vers 1 · 1 Erwähnung", "Vers 2 · 3 Erwähnungen"]);
    items[1].onClickHandler?.();
    await settle();
    expect((view as any).activeVerse).toBe(2);
  });

  it("switches to the study tab when tapped in the narrow layout", async () => {
    const { view } = harness({ 2: 1 });
    await view.onOpen();
    await view.gotoPosition(MOSE, 49, null);
    await settle();
    (view as any).contentEl.clientWidth = 500;
    view.onResize();
    expect((view as any).narrow).toBe(true);

    const gutter = allWithClass((view as any).bodyEl as El, "bsc-note-gutter")[0];
    await allWithClass(gutter, "bsc-verse-badge")[0].click();
    await settle();

    expect((view as any).splitEl.dataset.pane).toBe("study");
  });

  it("stays on the text when tapped in the wide layout", async () => {
    const { view } = harness({ 2: 1 });
    await view.onOpen();
    await view.gotoPosition(MOSE, 49, null);
    await settle();
    (view as any).splitEl.dataset.pane = "bible";

    const gutter = allWithClass((view as any).bodyEl as El, "bsc-note-gutter")[0];
    await allWithClass(gutter, "bsc-verse-badge")[0].click();
    await settle();

    expect((view as any).splitEl.dataset.pane).toBe("bible");
  });

  it("follows a background note-count change without a full redraw", async () => {
    const { view, fireIndexUpdate } = harness({ 2: 1 });
    await view.onOpen();
    await view.gotoPosition(MOSE, 49, null);
    await settle();

    const chapterBefore = allWithClass((view as any).bodyEl as El, "bsc-chapter")[0];

    // A note gets added to verse 1, and one removed from verse 2 — as if the
    // indexer had just rescanned the vault in the background.
    (view as any).indexer.countFor = (_b: unknown, _c: unknown, verse: number) =>
      verse === 1 ? 1 : 0;
    fireIndexUpdate();
    await settle();

    const chapterAfter = allWithClass((view as any).bodyEl as El, "bsc-chapter")[0];
    expect(chapterAfter, "the chapter itself was not rebuilt").toBe(chapterBefore);

    const gutter = allWithClass((view as any).bodyEl as El, "bsc-note-gutter")[0];
    const markers = allWithClass(gutter, "bsc-verse-badge");
    expect(markers, "the marker moved to verse 1, not verse 2 any more").toHaveLength(1);
  });

  it("keeps gutter layout intact when narrow", async () => {
    const { view } = harness({ 2: 1 });
    await view.onOpen();
    await view.gotoPosition(MOSE, 49, null);
    await settle();

    (view as any).contentEl.clientWidth = 500;
    view.onResize();

    expect((view as any).contentEl.hasClass("is-narrow")).toBe(true);
    const gutter = allWithClass((view as any).bodyEl as El, "bsc-note-gutter")[0];
    const markers = allWithClass(gutter, "bsc-verse-badge");
    expect(markers).toHaveLength(1);
  });

});
