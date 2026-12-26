import { describe, it, expect } from "vitest";
import { BibleReaderView } from "../../src/views/BibleReaderView";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { mergeSettings } from "../../src/core/settings";
import { El } from "../__tests__/support/fakedom";
import { TFile } from "obsidian";

/**
 * The reader draws a chapter as flowing text: one element and one number per
 * verse, no paragraph or poetry blocks — also where an old `layout.json` still
 * lies in the vault. All text is invented.
 */

const MOSE = BIBLE_BOOKS[0];
const PATH = "_System/Bibel/01 1. Mose/1. Mose 1.md";
const CHAPTER =
  "# 1. Mose 1\n\n***\n\n###### 1\nEins zwei drei.\n\n###### 2\nVier fuenf.\n\n" +
  "###### 3\nErste Zeile Zweite Zeile\n";
// What the removed layout feature used to read; it must change nothing now.
const LAYOUT = JSON.stringify({
  "1:1": { "1": [15, [[0, "p"]]], "2": [11, []], "3": [24, [[0, "l"], [12, "i"]]] },
});

function world(layoutFile: string | null) {
  const app: any = {
    vault: {
      configDir: ".obsidian",
      on: () => ({}),
      getAbstractFileByPath: (p: string) =>
        p.normalize("NFC") === PATH ? Object.assign(new TFile(), { path: p }) : null,
      cachedRead: async () => CHAPTER,
      getResourcePath: () => "",
      adapter: {
        read: async () => {
          if (layoutFile === null) throw new Error("ENOENT");
          return layoutFile;
        },
      },
    },
    metadataCache: { getFirstLinkpathDest: () => null, getFileCache: () => null },
    workspace: { requestSaveLayout: () => {} },
  };
  const reader = new BibleReaderView(
    { app } as any,
    {
      settings: () => mergeSettings(undefined),
      indexer: { countFor: () => 0, mentionsFor: () => [], onUpdate: () => () => {} } as any,
      media: { forVerse: () => [], resolve: () => null } as any,
      excludeFolder: async () => {},
    },
  );
  (reader as any).app = app;
  return reader;
}

function allWithClass(el: El, cls: string): El[] {
  const hit = el.cls.split(/\s+/).includes(cls) ? [el] : [];
  return [...hit, ...el.children.flatMap((child) => allWithClass(child, cls))];
}

async function drawn(layoutFile: string | null): Promise<El> {
  const reader = world(layoutFile);
  await reader.onOpen();
  await reader.gotoPosition(MOSE, 1, 1);
  return (reader as any).contentEl as El;
}

describe("Reader — flowing text", () => {
  it("draws flowing text, one verse and one number each, whether or not a layout file lies there", async () => {
    for (const file of [LAYOUT, null]) {
      const root = await drawn(file);
      expect(allWithClass(root, "bsc-block")).toHaveLength(0);
      expect(allWithClass(root, "bsc-verse").map((v) => v.getAttribute("data-verse"))).toEqual(["1", "2", "3"]);
      expect(allWithClass(root, "bsc-verse-num").map((n) => n.text)).toEqual(["1", "2", "3"]);
      expect(allWithClass(root, "bsc-verse-text").map((t) => t.text).at(-1)).toBe("Erste Zeile Zweite Zeile");
    }
  });

  it("persists and restores activeVerseRange in getState and setState", async () => {
    const reader = world(null);
    await reader.gotoPosition(MOSE, 1, 1, 2);

    const state = reader.getState();
    expect(state.bookNumber).toBe(1);
    expect(state.chapter).toBe(1);
    expect(state.verse).toBe(1);
    expect(state.endVerse).toBe(2);

    const newReader = world(null);
    await newReader.setState(state, { history: false });

    const restoredState = newReader.getState();
    expect(restoredState.verse).toBe(1);
    expect(restoredState.endVerse).toBe(2);
    expect((newReader as any).activeVerseRange).toEqual({ start: 1, end: 2 });
  });
});
