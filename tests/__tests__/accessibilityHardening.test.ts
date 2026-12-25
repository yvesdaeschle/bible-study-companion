import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { BookPickerModal } from "../../src/modals/BookPickerModal";
import { QuickInsertModal } from "../../src/modals/QuickInsertModal";
import { showPopover, hidePopover, type PopoverEntry } from "../../src/ui/Popover";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { El } from "./support/fakedom";

(globalThis as any).ResizeObserver ??= class {
  observe() {}
  disconnect() {}
};

function windowWithDocument(innerWidth = 1200, innerHeight = 900) {
  const body = new El("body");
  const win = {
    setTimeout: (fn: () => void, ms?: number) => setTimeout(fn, ms) as unknown as number,
    clearTimeout: (id: number) => clearTimeout(id as unknown as NodeJS.Timeout),
    innerWidth,
    innerHeight,
    addEventListener() {},
    removeEventListener() {},
  };
  const listeners: { typ: string; fn: (e: unknown) => void }[] = [];
  const doc = {
    body,
    defaultView: win,
    addEventListener(typ: string, fn: (e: unknown) => void) {
      listeners.push({ typ, fn });
    },
    removeEventListener(typ: string, fn: (e: unknown) => void) {
      const i = listeners.findIndex((z) => z.typ === typ && z.fn === fn);
      if (i >= 0) listeners.splice(i, 1);
    },
    activeElement: body,
  };
  return { body, listeners, doc: doc as unknown as Document };
}

const anchor = { top: 100, bottom: 120, left: 50, width: 40, height: 20 } as DOMRect;

describe("Accessibility Hardening", () => {
  beforeEach(() => {
    (globalThis as any).__openModals = [];
  });

  afterEach(() => {
    hidePopover();
  });

  it("ensures BookPickerModal search input has an accessible label", () => {
    const modal = new BookPickerModal(
      {} as never,
      BIBLE_BOOKS[0],
      1,
      () => {},
    );
    modal.open();
    const content = (modal as unknown as { contentEl: El }).contentEl;
    const searchInput = content.querySelector(".bsc-picker-search") as El;
    expect(searchInput).not.toBeNull();
    expect(searchInput.getAttribute("aria-label")).toBe("Buch oder Bibelstelle filtern");

    // No tabs: the picker is the book grid.
    expect(content.querySelector(".bsc-picker-tabs")).toBeNull();
  });

  it("ensures QuickInsertModal query input has accessible aria-label", () => {
    const modal = new QuickInsertModal(
      { workspace: { getActiveViewOfType: () => null } } as never,
      () => ({} as never),
      () => {},
    );
    modal.open();
    const content = (modal as unknown as { contentEl: El }).contentEl;
    const inputRow = content.querySelector(".bsc-quick-input") as El;
    expect(inputRow).not.toBeNull();
    const input = inputRow.querySelector("input") as El;
    expect(input).not.toBeNull();
    expect(input.getAttribute("aria-label")).toBe("Bibelstelle suchen oder einfügen");
  });

  it("ensures Popover has role=toolbar and accessible aria-label", () => {
    const w = windowWithDocument();
    const entries: PopoverEntry[] = [
      { kind: "icon", icon: "copy", label: "Kopieren", run: () => {} },
    ];
    showPopover(entries, anchor, w.doc);
    const popover = w.body.children.find((c) => c.cls.includes("bsc-popover"));
    expect(popover).toBeDefined();
    expect(popover?.getAttribute("role")).toBe("toolbar");
    expect(popover?.getAttribute("aria-label")).toBe("Versaktionen");
  });

  it("enforces roving tabindex on verse numbers in BibleReaderView", async () => {
    const { BibleReaderView } = await import("../../src/views/BibleReaderView");
    const { makeServices } = await import("./support/services");
    const { TFile } = await import("obsidian");

    const chapterMarkdown = `# 1. Mose 1\n\n###### 1\nVers eins.\n\n###### 2\nVers zwei.\n\n###### 3\nVers drei.\n`;
    const app: any = {
      vault: {
        on: () => ({}),
        getAbstractFileByPath: (p: string) => {
          const f = new TFile();
          f.path = p;
          return f;
        },
        cachedRead: () => Promise.resolve(chapterMarkdown),
      },
      metadataCache: { getFirstLinkpathDest: () => null },
      workspace: { requestSaveLayout: () => {} },
    };
    const indexer: any = { countFor: () => 0, notesFor: () => [], chapterMentionsFor: () => [], mentionsFor: () => [], onUpdate: () => () => {} };
    const media: any = { forVerse: () => [], resolve: () => null };

    const leaf: any = { app };
    const view = new BibleReaderView(leaf, makeServices({ indexer, media }));
    (view as any).app = app;
    await view.onOpen();

    const root = (view as any).contentEl as El;
    const verseNums = root.querySelectorAll(".bsc-verse-num");
    expect(verseNums).toHaveLength(3);

    // Initial state: verse 1 has tabindex 0, others have -1
    expect(verseNums[0].getAttribute("tabindex")).toBe("0");
    expect(verseNums[1].getAttribute("tabindex")).toBe("-1");
    expect(verseNums[2].getAttribute("tabindex")).toBe("-1");

    // Activate verse 2
    await (view as any).setActiveVerse(2);
    expect(verseNums[0].getAttribute("tabindex")).toBe("-1");
    expect(verseNums[1].getAttribute("tabindex")).toBe("0");
    expect(verseNums[2].getAttribute("tabindex")).toBe("-1");

    // Clear active verse: resets to verse 1 having tabindex 0
    await (view as any).clearActiveVerse();
    expect(verseNums[0].getAttribute("tabindex")).toBe("0");
    expect(verseNums[1].getAttribute("tabindex")).toBe("-1");
    expect(verseNums[2].getAttribute("tabindex")).toBe("-1");

    // Accessible names must include verse numbers
    expect(verseNums[0].getAttribute("aria-label")).toBe("Vers 1 · Klick: Menü");
    expect(verseNums[1].getAttribute("aria-label")).toBe("Vers 2 · Klick: Menü");
  });

  it("provides role=tablist and aria-selected state on narrow reader tabs", async () => {
    const { BibleReaderView } = await import("../../src/views/BibleReaderView");
    const { makeServices } = await import("./support/services");
    const { TFile } = await import("obsidian");

    const app: any = {
      vault: {
        on: () => ({}),
        getAbstractFileByPath: () => new TFile(),
        cachedRead: () => Promise.resolve("# 1. Mose 1\n\n###### 1\nText.\n"),
      },
      metadataCache: { getFirstLinkpathDest: () => null },
      workspace: { requestSaveLayout: () => {} },
    };
    const leaf: any = { app };
    const view = new BibleReaderView(leaf, makeServices({}));
    (view as any).app = app;
    await view.onOpen();

    const root = (view as any).contentEl as El;
    const tablist = root.querySelector("[role='tablist']") as El;
    expect(tablist).not.toBeNull();
    expect(tablist.getAttribute("aria-label")).toBe("Ansichtsumschaltung");

    const tabs = tablist.querySelectorAll("[role='tab']");
    expect(tabs).toHaveLength(2);
    expect(tabs[0].getAttribute("role")).toBe("tab");
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    expect(tabs[1].getAttribute("role")).toBe("tab");
    expect(tabs[1].getAttribute("aria-selected")).toBe("false");
  });
});
