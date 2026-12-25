import { describe, it, expect } from "vitest";
import { buildScriptureCard } from "../../src/render/scriptureCard";
import { buildEmbedViewModel } from "../../src/core/embedViewModel";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { El } from "../__tests__/support/fakedom";

describe("buildScriptureCard — the title", () => {
  it("opens the passage in the reader", () => {
    const ref = { book: BIBLE_BOOKS[0], chapter: 49, startVerse: 14, endVerse: 15 };
    const vm = buildEmbedViewModel(ref, "# 1. Mose 49\n\n###### 14\nEins.\n\n###### 15\nZwei.\n");
    const target = new El();
    let opened: unknown = null;

    buildScriptureCard(target as any, vm, { openInReader: (r: unknown) => (opened = r) } as any);
    const title = allByClass(target, "bsc-embed-title")[0];
    (title.onclick as any)({ preventDefault() {} });

    expect(opened).toEqual(vm.ref);
  });

  it("renders a clean header with title and no translation badge or external footer", () => {
    const ref = { book: BIBLE_BOOKS[0], chapter: 49, startVerse: 14, endVerse: 15 };
    const vm = buildEmbedViewModel(ref, "# 1. Mose 49\n\n###### 14\nEins.\n\n###### 15\nZwei.\n");
    const target = new El();

    buildScriptureCard(target as any, vm, { openInReader: () => {} } as any);

    const meta = allByClass(target, "bsc-embed-meta")[0];
    expect(meta).toBeDefined();
    expect(allByClass(meta, "bsc-badge")).toHaveLength(0);
    expect(allByClass(target, "bsc-embed-footer")).toHaveLength(0);

    const card = allByClass(target, "bsc-scripture-embed")[0];
    expect(card.getAttribute("role")).toBe("group");
    expect(card.getAttribute("aria-label")).toBe(`Bibelstelle ${vm.title}`);
  });
});

function allByClass(e: El, cls: string): El[] {
  return [...(e.cls.split(/\s+/).includes(cls) ? [e] : []), ...e.children.flatMap((k) => allByClass(k, cls))];
}

describe("buildScriptureCard — across chapters", () => {
  const CHAPTER_49 = "# 1. Mose 49\n\n###### 32\nZweiunddreißig.\n\n###### 33\nDreiunddreißig.\n";
  const CHAPTER_50 = "# 1. Mose 50\n\n###### 1\nEins zwei.\n\n###### 2\nDrei.\n";
  const ref = { book: BIBLE_BOOKS[0], chapter: 49, startVerse: 33, endVerse: 2, endChapter: 50 };
  const words = (el: El): string => [el.text, ...el.children.map(words)].filter(Boolean).join("");

  it("names the chapter where the passage enters it", () => {
    const vm = buildEmbedViewModel(ref, CHAPTER_49, new Map([[50, CHAPTER_50]]));
    const target = new El();

    buildScriptureCard(target as any, vm, { openInReader: () => {} } as any);

    expect(words(allByClass(target, "bsc-embed-body")[0])).toBe("33Dreiunddreißig. 50:1Eins zwei. 2Drei. ");
    expect(allByClass(target, "is-chapter-start").map((e) => e.text)).toEqual(["50:1"]);
    expect(words(allByClass(target, "bsc-embed-title")[0])).toBe("1. Mose 49:33-50:2");
  });

  it("says which chapter file is missing", () => {
    const vm = buildEmbedViewModel(ref, CHAPTER_49, new Map([[50, null]]));
    const target = new El();

    buildScriptureCard(target as any, vm, { openInReader: () => {} } as any);

    expect(words(allByClass(target, "bsc-embed-body")[0])).toContain("(1. Mose 50 nicht gefunden)");
  });

  it("reads both chapter files", async () => {
    const { TFile } = await import("obsidian");
    const { loadScriptureCard } = await import("../../src/render/scriptureCard");
    const { chapterPath } = await import("../../src/core/pathResolver");
    const files = new Map([
      [chapterPath(BIBLE_BOOKS[0], 49, "Bibel"), CHAPTER_49],
      [chapterPath(BIBLE_BOOKS[0], 50, "Bibel"), CHAPTER_50],
    ]);
    const app = {
      vault: {
        getAbstractFileByPath: (path: string) => {
          if (!files.has(path)) return null;
          const file = new TFile();
          file.path = path;
          return file;
        },
        cachedRead: (file: { path: string }) => Promise.resolve(files.get(file.path) ?? ""),
      },
    };
    const card = await loadScriptureCard(app as any, ref, { bibleFolder: "Bibel", language: "de" } as any);

    expect(card?.verses.map((v) => `${v.chapter}:${v.number}`)).toEqual(["49:33", "50:1", "50:2"]);
  });
});

describe("buildScriptureCard — disjoint verse lists", () => {
  it("renders only the requested verses with a dashed divider between ranges", () => {
    const psalm = BIBLE_BOOKS.find((b) => b.number === 19)!;
    const ref = {
      book: psalm,
      chapter: 77,
      startVerse: 1,
      endVerse: 2,
      ranges: [
        { start: 1, end: 2 },
        { start: 4, end: 4 },
      ],
    };
    const md = "###### 1\nEins.\n\n###### 2\nZwei.\n\n###### 3\nDrei.\n\n###### 4\nVier.\n";
    const vm = buildEmbedViewModel(ref, md);
    const target = new El();
    const words = (el: El): string => [el.text, ...el.children.map(words)].filter(Boolean).join("");
    let opened: unknown = null;

    buildScriptureCard(target as any, vm, { openInReader: (r: unknown) => (opened = r) } as any);

    expect(words(allByClass(target, "bsc-embed-title")[0])).toBe("Psalm 77:1-2, 4");
    expect(words(allByClass(target, "bsc-embed-body")[0])).toBe("1Eins. 2Zwei. 4Vier. ");
    const rules = allByClass(target, "bsc-embed-rule");
    expect(rules).toHaveLength(1);
    expect(rules[0].getAttribute("aria-hidden")).toBe("true");
    const bodyChildren = allByClass(target, "bsc-embed-body")[0].children;
    const ruleIndex = bodyChildren.indexOf(rules[0]);
    expect(bodyChildren[ruleIndex + 1].text).toBe("4");
    (allByClass(target, "bsc-embed-title")[0].onclick as any)({ preventDefault() {} });
    expect(opened).toEqual(vm.ref);
  });

  it("omits the divider for a contiguous range with a missing verse in the file", () => {
    const psalm = BIBLE_BOOKS.find((b) => b.number === 19)!;
    const ref = { book: psalm, chapter: 77, startVerse: 1, endVerse: 3 };
    const md = "###### 1\nEins.\n\n###### 3\nDrei.\n";
    const vm = buildEmbedViewModel(ref, md);
    const target = new El();

    buildScriptureCard(target as any, vm, { openInReader: () => {} } as any);

    expect(allByClass(target, "bsc-embed-rule")).toHaveLength(0);
  });
});
