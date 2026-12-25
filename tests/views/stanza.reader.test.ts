import { describe, it, expect } from "vitest";
import { BibleReaderView } from "../../src/views/BibleReaderView";
import { parseChapter } from "../../src/core/chapterParser";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { mergeSettings } from "../../src/core/settings";
import { El } from "../__tests__/support/fakedom";
import { TFile } from "obsidian";

/**
 * Stanza headings — the Hebrew letters of the acrostics.
 *
 * They used to run on at the end of the verse before („… Ende. ב (Bet)“). The
 * chapter files carry them as `##### …` before the verse they head, or on a
 * line of their own inside a verse (Psalms 111 and 112). All text is invented.
 */

const PSALM = BIBLE_BOOKS[18];
const PATH = "_System/Bibel/19 Psalm/Psalm 119.md";

const ACROSTIC = [
  "# Psalm 119",
  "",
  "[[Psalm 118|← Psalm 118]] | [[Psalm]] | [[Psalm 120|Psalm 120 →]]",
  "***",
  "",
  "",
  "##### א (Aleph)",
  "",
  "###### 1",
  "Erster Vers.",
  "",
  "##### ב (Bet)",
  "",
  "###### 2",
  "Zweiter Vers.",
  "",
  "###### 3",
  "Lobt ihn!",
  "##### ג (Gimel)",
  "Dritter Vers geht weiter.",
  "",
].join("\n");

describe("parseChapter — stanza headings", () => {
  const chapter = parseChapter(ACROSTIC);

  it("keeps the letter out of the verse before", () => {
    expect(chapter.byNumber.get(1)?.text).toBe("Erster Vers.");
    expect(chapter.byNumber.get(2)?.text).toBe("Zweiter Vers.");
  });

  it("gives the heading to the verse it stands before, also the first one in the head", () => {
    expect(chapter.byNumber.get(1)?.stanzas).toEqual([{ at: 0, text: "א (Aleph)" }]);
    expect(chapter.byNumber.get(2)?.stanzas).toEqual([{ at: 0, text: "ב (Bet)" }]);
  });

  it("places a heading inside a verse and joins the text across it with one space", () => {
    const three = chapter.byNumber.get(3)!;
    expect(three.text).toBe("Lobt ihn! Dritter Vers geht weiter.");
    expect(three.stanzas).toEqual([{ at: three.text.indexOf("Dritter"), text: "ג (Gimel)" }]);
  });

  it("leaves a chapter without headings exactly as it was", () => {
    const plain = parseChapter("# 1. Mose 1\n\n***\n\n###### 1\nEins.\n\n###### 2\nZwei.\n");
    expect(plain.verses.map((v) => [v.text, v.stanzas])).toEqual([["Eins.", undefined], ["Zwei.", undefined]]);
  });

  it("hands a heading after the superscription to verse 1", () => {
    const parsed = parseChapter("# Psalm 25\n\n***\n\n###### -\n*Von David.*\n\n##### א (Aleph)\n\n###### 1\nEins.\n");
    expect(parsed.superscription?.text).toBe("*Von David.*");
    expect(parsed.byNumber.get(1)?.stanzas).toEqual([{ at: 0, text: "א (Aleph)" }]);
  });
});

function harness(content: string) {
  const app: any = {
    vault: {
      configDir: ".obsidian",
      on: () => ({}),
      getAbstractFileByPath: (p: string) => (p.normalize("NFC") === PATH ? Object.assign(new TFile(), { path: p }) : null),
      cachedRead: async () => content,
      getResourcePath: () => "",
      adapter: {
        read: async () => {
          throw new Error("ENOENT");
        },
        getResourcePath: (p: string) => p,
      },
    },
    metadataCache: { getFirstLinkpathDest: () => null },
    workspace: { requestSaveLayout: () => {} },
  };
  const view = new BibleReaderView({ app } as any, {
    settings: () => mergeSettings(undefined),
    indexer: { countFor: () => 0, notesFor: () => [], chapterMentionsFor: () => [], mentionsFor: () => [], onUpdate: () => () => {} } as any,
    media: { forVerse: () => [], resolve: () => null } as any,
    excludeFolder: async () => {},
  });
  (view as any).app = app;
  return view;
}

function allWithClass(el: El, cls: string): El[] {
  const hit = el.cls.split(/\s+/).includes(cls) ? [el] : [];
  return [...hit, ...el.children.flatMap((child) => allWithClass(child, cls))];
}

describe("Reader — stanza headings", () => {
  it("draws each heading as a line of its own, the letter not as text", async () => {
    const view = harness(ACROSTIC);
    await view.onOpen();
    await view.gotoPosition(PSALM, 119, null);
    const body = (view as any).bodyEl as El;

    const stanzas = allWithClass(body, "bsc-stanza");
    expect(stanzas.map((s) => s.getAttribute("data-stanza"))).toEqual(["א (Aleph)", "ב (Bet)", "ג (Gimel)"]);
    expect(stanzas.every((s) => !s.text)).toBe(true);
  });

  it("puts a heading before its verse, outside it, and one inside a verse at its place", async () => {
    const view = harness(ACROSTIC);
    await view.onOpen();
    await view.gotoPosition(PSALM, 119, null);
    const chapter = allWithClass((view as any).bodyEl as El, "bsc-chapter")[0];

    const order = chapter.children
      .map((child) => (child.cls.includes("bsc-stanza") ? "stanza" : child.cls.includes("bsc-verse") ? `v${child.dataset.verse}` : ""))
      .filter(Boolean);
    expect(order).toEqual(["stanza", "v1", "stanza", "v2", "v3"]);

    const three = allWithClass(chapter, "bsc-verse").find((v) => v.dataset.verse === "3")!;
    const inside = three.children
      .filter((child) => !child.cls.includes("bsc-verse-num"))
      .map((child) => (child.cls.includes("bsc-stanza") ? "|" : child.text));
    expect(inside).toEqual(["Lobt ihn! ", "|", "Dritter Vers geht weiter."]);
  });
});
