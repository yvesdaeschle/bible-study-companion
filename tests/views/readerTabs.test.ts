import { describe, it, expect } from "vitest";
import { TFile } from "obsidian";
import { BibleReaderView } from "../../src/views/BibleReaderView";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { mergeSettings } from "../../src/core/settings";
import { El } from "../__tests__/support/fakedom";

/**
 * The two tabs of the narrow Bible view (study-pane spec: "The narrow reader
 * labels its two tabs by their content").
 *
 * Below 650 px text and study are offered as two tabs. The first no longer says
 * "Bibel" — that is the view's own name, one line above — and the second is
 * "Studium", or "Vers 14" once a verse is active.
 */

const MOSE = BIBLE_BOOKS[0];
const PATH = "_System/Bibel/01 1. Mose/1. Mose 49.md";
const CHAPTER = "# 1. Mose 49\n\n***\n\n###### 14\nErfundener Text.\n\n###### 15\nNoch einer.\n";

function reader() {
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
      getResourcePath: () => "",
    },
    metadataCache: { getFirstLinkpathDest: () => null, getFileCache: () => null },
    workspace: { requestSaveLayout: () => {} },
  };
  const indexer: any = { countFor: () => 0, mentionsFor: () => [], onUpdate: () => () => {} };
  const media: any = { forVerse: () => [], resolve: () => null };
  const view = new BibleReaderView(
    { app } as any,
    {
      settings: () => mergeSettings(undefined),
      indexer,
      media,
      excludeFolder: async () => {},
    },
  );
  (view as any).app = app;
  return view;
}

function tabLabels(view: BibleReaderView): string[] {
  const walk = (el: El): El[] => [el, ...el.children.flatMap(walk)];
  return walk((view as any).contentEl as El)
    .filter((el) => el.cls.split(/\s+/).includes("bsc-tab"))
    .map((el) => el.textContent);
}

describe("the narrow reader's tabs", () => {
  it("read 'Text' and 'Studium' while no verse is active", async () => {
    const view = reader();
    await view.onOpen();
    await view.gotoPosition(MOSE, 49, null);

    expect(tabLabels(view)).toEqual(["Text", "Studium"]);
  });

  it("read 'Text' and 'Vers 14' once verse 14 is active", async () => {
    const view = reader();
    await view.onOpen();
    await view.gotoPosition(MOSE, 49, 14);

    expect(tabLabels(view)).toEqual(["Text", "Vers 14"]);
  });
});

describe("The study tab keeps its elements across redraws", () => {
  it("does not replace the button's children when the label stays the same", async () => {
    const view = reader();
    await view.onOpen();
    await view.gotoPosition(MOSE, 49, 14);
    const tab = (view as any).studyTabEl as El;
    const before = [...tab.children];

    // Another chapter draw — the label is still „Vers 14“. A click that began
    // on the tab just before would otherwise lose its target and never arrive.
    await view.gotoPosition(MOSE, 49, 14);
    (view as any).refreshStudyTab();

    expect(tab.children).toHaveLength(before.length);
    tab.children.forEach((child, i) => expect(child).toBe(before[i]));
  });

  it("updates the label in place when the verse changes", async () => {
    const view = reader();
    await view.onOpen();
    await view.gotoPosition(MOSE, 49, 14);
    const tab = (view as any).studyTabEl as El;
    const before = [...tab.children];

    await view.gotoPosition(MOSE, 49, 15);

    expect(tab.textContent).toContain("Vers 15");
    tab.children.forEach((child, i) => expect(child).toBe(before[i]));
  });
});

describe("the tabs and their panels (critique 5.14)", () => {
  const narrow = (view: BibleReaderView, width: number) => {
    Object.defineProperty((view as any).contentEl, "clientWidth", { value: width, configurable: true });
    view.onResize();
  };

  it("give two readers ids of their own", async () => {
    const a = reader();
    const b = reader();
    await a.onOpen();
    await b.onOpen();

    expect((a as any).studyTabEl.getAttribute("id")).not.toBe((b as any).studyTabEl.getAttribute("id"));
    expect((a as any).bibleTabEl.getAttribute("id")).not.toBe((b as any).bibleTabEl.getAttribute("id"));
  });

  it("link tab and panel only while the tabs are shown", async () => {
    const view = reader();
    await view.onOpen();
    await view.gotoPosition(MOSE, 49, 14);
    const body = (view as any).bodyEl as El;
    const tab = (view as any).bibleTabEl as El;

    narrow(view, 400);
    expect(body.getAttribute("role")).toBe("tabpanel");
    expect(body.getAttribute("aria-labelledby")).toBe(tab.getAttribute("id"));
    expect(tab.getAttribute("aria-controls")).toBe((body as any).id);

    // Side by side the tab bar is hidden: no panel named after an unreachable tab.
    narrow(view, 900);
    expect(body.getAttribute("role")).toBeNull();
    expect(body.getAttribute("aria-labelledby")).toBeNull();
    expect(tab.getAttribute("aria-controls")).toBeNull();
  });

  it("go to the first and the last tab with Home and End", async () => {
    const view = reader();
    await view.onOpen();
    narrow(view, 400);
    const split = (view as any).splitEl as El;

    ((view as any).bibleTabEl as El).fire("keydown", { key: "End" });
    expect(split.dataset.pane).toBe("study");
    ((view as any).studyTabEl as El).fire("keydown", { key: "Home" });
    expect(split.dataset.pane).toBe("bible");
  });
});
