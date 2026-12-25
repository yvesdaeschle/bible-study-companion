import { describe, expect, it } from "vitest";
import { BibleReaderView } from "../../src/views/BibleReaderView";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { mergeSettings } from "../../src/core/settings";
import { El } from "../__tests__/support/fakedom";
import { TFile } from "obsidian";

/** „Zurück“ in the reader, as in JW Library. All text is invented. */

const MOSE = BIBLE_BOOKS[0];
const JOHN = BIBLE_BOOKS[42];
const CHAPTER = "# Kapitel\n\n***\n\n###### 1\nEins zwei drei.\n\n###### 2\nVier fuenf.\n";
function reader() {
  const app: any = {
    vault: {
      configDir: ".obsidian",
      on: () => ({}),
      getAbstractFileByPath: (p: string) => Object.assign(new TFile(), { path: p }),
      cachedRead: async () => CHAPTER,
      getResourcePath: () => "",
      adapter: {
        read: async () => {
          throw new Error("ENOENT");
        },
        getResourcePath: (p: string) => p,
      },
    },
    metadataCache: { getFirstLinkpathDest: () => null, getFileCache: () => null },
    workspace: { requestSaveLayout: () => {}, getLeavesOfType: () => [] },
  };
  const view = new BibleReaderView({ app } as any, {
    settings: () => mergeSettings(undefined),
    indexer: { countFor: () => 0, mentionsFor: () => [], onUpdate: () => () => {} } as any,
    media: { forVerse: () => [], resolve: () => null } as any,
    excludeFolder: async () => {},
  });
  (view as any).app = app;
  return view;
}

function byClass(el: El, cls: string): El[] {
  const hit = el.cls.split(/\s+/).includes(cls) ? [el] : [];
  return [...hit, ...el.children.flatMap((child) => byClass(child, cls))];
}
const title = (view: BibleReaderView) => ((view as any).titleTextEl as El).text;
const back = (view: BibleReaderView) => byClass((view as any).contentEl as El, "bsc-nav-back")[0];

describe("Reader — Zurück", () => {
  it("has nothing to go back to at first", async () => {
    const view = reader();
    await view.onOpen();
    expect(back(view).cls).toContain("is-hidden");
  });

  it("returns from a jump to where the reader was, not through every chapter turned", async () => {
    const view = reader();
    await view.onOpen();
    await view.gotoPosition(MOSE, 3, 2);
    await view.gotoPosition(MOSE, 4, null, null, { record: false });
    await view.gotoPosition(JOHN, 1, 1);
    expect(title(view)).toBe("Johannes 1");
    expect(back(view).cls).not.toContain("is-hidden");

    await view.goBack();
    expect(title(view)).toBe("1. Mose 4");
    await view.goBack();
    expect(title(view)).toBe("1. Mose 1");
    expect(back(view).cls).toContain("is-hidden");
  });
});

const arrow = (view: BibleReaderView, label: string) =>
  byClass((view as any).contentEl as El, "bsc-nav-arrow").find((el) => el.getAttribute("aria-label") === label)!;

describe("Reader — header arrows and history (critique 4.1)", () => {
  it("disables the chapter arrow that leads past the start or the end of the Bible", async () => {
    const view = reader();
    await view.onOpen();
    await view.gotoPosition(MOSE, 1, null);
    expect((arrow(view, "Vorheriges Kapitel") as any).disabled).toBe(true);
    expect((arrow(view, "Nächstes Kapitel") as any).disabled).toBe(false);
    await view.gotoPosition(BIBLE_BOOKS[65], 22, null);
    expect((arrow(view, "Nächstes Kapitel") as any).disabled).toBe(true);
    expect((arrow(view, "Vorheriges Kapitel") as any).disabled).toBe(false);
  });

  it("opens the history list from the keyboard and names each place once", async () => {
    const { Menu } = await import("obsidian");
    const shown: any[] = [];
    const original = Menu.prototype.showAtPosition;
    Menu.prototype.showAtPosition = function (this: any) {
      shown.push(this);
      return this;
    };
    try {
      const view = reader();
      await view.onOpen();
      await view.gotoPosition(JOHN, 1, 1);
      await view.gotoPosition(MOSE, 2, null);
      await view.gotoPosition(JOHN, 1, 1);
      await view.gotoPosition(MOSE, 3, null);
      back(view).fire("keydown", { key: "ArrowDown", preventDefault() {} });
      const titles = shown[0].items.map((item: any) => item.title);
      expect(titles).toEqual(["Johannes 1:1", "1. Mose 2", "1. Mose 1"]);
    } finally {
      Menu.prototype.showAtPosition = original;
    }
  });

  it("leaves ↓ on „Zurück“ to the button: the reader's scope does not step the verse", async () => {
    // Obsidian runs the view's scope before the button's own listener; in the
    // real app ↓ on the focused „Zurück“ moved to the next verse and the
    // history never opened.
    const view = reader();
    await view.onOpen();
    await view.gotoPosition(JOHN, 1, 1);
    await view.gotoPosition(MOSE, 1, 1);
    const handlers = ((view as any).scope.registered as any[]).filter((r) => r.key === "ArrowDown");
    expect(handlers.length).toBeGreaterThan(0);
    const event = { key: "ArrowDown", target: back(view), defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
    for (const handler of handlers) expect(handler.func(event)).not.toBe(false);
    expect(event.defaultPrevented).toBe(false);
    expect((view as any).activeVerse).toBe(1);
  });
});
