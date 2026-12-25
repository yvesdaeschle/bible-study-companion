import { describe, it, expect } from "vitest";
import { BibleReaderView } from "../../src/views/BibleReaderView";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { mergeSettings } from "../../src/core/settings";
import { El } from "../__tests__/support/fakedom";
import { TFile } from "obsidian";

/**
 * The Psalm's superscription in the reader.
 *
 * 124 chapters carry a line `###### -` above verse 1. It fell away because the
 * parser recognised only `###### <number>` as a verse — in the reader it was
 * invisible, while in the JW Library it stands in italics above verse 1.
 *
 * The point of this file is not only *that* it appears, but that it is not a
 * verse: no number, no badge, no `data-plain-start`. A selection reads its
 * position off that attribute, and without it nothing can ever be written into
 * a Bible file at this spot.
 */

const PSALM = BIBLE_BOOKS[18]; // Psalm
const PATH = "_System/Bibel/19 Psalm/Psalm 23.md";

const PSALM_23 = [
  "# Psalm 23",
  "",
  "[[Psalm 22|← Psalm 22]] | [[Psalm]] | [[Psalm 24|Psalm 24 →]]",
  "***",
  "",
  "",
  "###### -",
  "*Ein Musikstück von David.*",
  "",
  "###### 1",
  "Erster Beispielvers im Psalm dreiundzwanzig.",
  "",
  "###### 2",
  "Auf saftigen Weiden lässt er mich lagern.",
  "",
].join("\n");

const WITHOUT = "# 1. Mose 49\n\n***\n\n###### 14\nỊssachar ist ein Esel.\n";

function harness(content: string, path: string) {
  const app: any = {
    vault: {
      on: () => ({}),
      getAbstractFileByPath: (p: string) => {
        if (p.normalize("NFC") !== path) return null;
        const file = new TFile();
        file.path = p;
        return file;
      },
      cachedRead: async () => content,
    },
    metadataCache: { getFirstLinkpathDest: () => null },
    workspace: { requestSaveLayout: () => {} },
  };
  const indexer: any = {
    countFor: () => 0,
    notesFor: () => [],
    chapterMentionsFor: () => [], mentionsFor: () => [],
    onUpdate: () => () => {},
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
  return view;
}

/** Every element in the tree whose class list contains `cls`. */
function allWithClass(el: El, cls: string): El[] {
  const hit = el.cls.split(/\s+/).includes(cls) ? [el] : [];
  return [...hit, ...el.children.flatMap((child) => allWithClass(child, cls))];
}

describe("Reader — the Psalm's superscription", () => {
  it("draws it above the verses", async () => {
    const view = harness(PSALM_23, PATH);
    await view.onOpen();
    await view.gotoPosition(PSALM, 23, null);

    const body = (view as any).bodyEl as El;
    const lines = allWithClass(body, "bsc-superscription");
    expect(lines, "exactly one superscription line").toHaveLength(1);
    expect(lines[0].text, "without asterisks").toBe("Ein Musikstück von David.");
  });

  it("puts it before the first verse", async () => {
    const view = harness(PSALM_23, PATH);
    await view.onOpen();
    await view.gotoPosition(PSALM, 23, null);

    const chapterEl = allWithClass((view as any).bodyEl as El, "bsc-chapter")[0];
    const order = chapterEl.children
      .map((child) => child.cls.split(/\s+/))
      .map((classes) =>
        classes.includes("bsc-superscription") ? "super" : classes.includes("bsc-verse") ? "verse" : "",
      )
      .filter(Boolean);
    expect(order).toEqual(["super", "verse", "verse"]);
  });

  it("gives it no verse number and no badge", async () => {
    const view = harness(PSALM_23, PATH);
    await view.onOpen();
    await view.gotoPosition(PSALM, 23, null);

    const line = allWithClass((view as any).bodyEl as El, "bsc-superscription")[0];
    expect(allWithClass(line, "bsc-verse-num"), "no number").toHaveLength(0);
    expect(allWithClass(line, "bsc-verse-badge"), "no badge").toHaveLength(0);
    expect(line.children, "no inner structure at all").toHaveLength(0);
  });

  it("carries no verse number — a selection inside it finds no verse", async () => {
    const view = harness(PSALM_23, PATH);
    await view.onOpen();
    await view.gotoPosition(PSALM, 23, null);

    const line = allWithClass((view as any).bodyEl as El, "bsc-superscription")[0];
    expect(line.dataset.verse).toBeUndefined();
  });

  it("draws nothing where the chapter has none", async () => {
    const path = "_System/Bibel/01 1. Mose/1. Mose 49.md";
    const view = harness(WITHOUT, path);
    await view.onOpen();
    await view.gotoPosition(BIBLE_BOOKS[0], 49, null);

    const body = (view as any).bodyEl as El;
    expect(allWithClass(body, "bsc-superscription")).toHaveLength(0);
    expect(allWithClass(body, "bsc-verse").length).toBeGreaterThan(0);
  });

  it("leaves the verses their text — the superscription is in none of them", async () => {
    const view = harness(PSALM_23, PATH);
    await view.onOpen();
    await view.gotoPosition(PSALM, 23, null);

    const verseTexts = allWithClass((view as any).bodyEl as El, "bsc-verse-text").map((el) => el.text);
    expect(verseTexts).toEqual([
      "Erster Beispielvers im Psalm dreiundzwanzig.",
      "Auf saftigen Weiden lässt er mich lagern.",
    ]);
    for (const text of verseTexts) expect(text).not.toContain("Musikstück");
  });
});
