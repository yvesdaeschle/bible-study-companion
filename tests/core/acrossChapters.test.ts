import { describe, it, expect } from "vitest";
import { parseReference, formatRef } from "../../src/core/referenceParser";
import { findMentions, mentionKeys } from "../../src/core/mentionScanner";
import { parseEmbedTarget } from "../../src/core/embedParser";
import { buildEmbedViewModel } from "../../src/core/embedViewModel";
import { buildEmbed, buildLink, buildQuote } from "../../src/core/insertBuilders";
import { addPipesToMarkdown, parseBibleLink } from "../../src/core/pipeMigration";
import { buildNoteReferences } from "../../src/core/noteReferenceList";
import { chapterSegments, compareEnds, versesOf } from "../../src/core/refRange";
import { spanCoversVerse } from "../__tests__/support/spanCoversVerse";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";

/**
 * Passages across a chapter boundary: „1Mo 49:33-50:2“.
 *
 * The chapter texts below are invented; only the verse numbering matters.
 */

const GENESIS = BIBLE_BOOKS[0];

/** "chapter:start-endChapter:end", or null. */
function read(input: string): string | null {
  const ref = parseReference(input);
  if (!ref) return null;
  return `${ref.book.number}|${ref.chapter}:${ref.startVerse}-${ref.endChapter ?? ref.chapter}:${ref.endVerse}`;
}

describe("parseReference across chapters", () => {
  it("reads every spelling of the end in another chapter", () => {
    expect(read("1Mo 49:33–50:2")).toBe("1|49:33-50:2");
    expect(read("1Mo 49:33-50:2")).toBe("1|49:33-50:2");
    expect(read("1. Mose 49:33-50:2")).toBe("1|49:33-50:2");
    expect(read("1. Mose 49:33 - 50:2")).toBe("1|49:33-50:2");
    expect(read("1. Mose 49,33-50:2")).toBe("1|49:33-50:2");
    // The anchor form a wiki link carries.
    expect(read("1. Mose 49#33-50:2")).toBe("1|49:33-50:2");
    expect(read("Genesis 49:33—50:2")).toBe("1|49:33-50:2");
  });

  it("spans more than two chapters", () => {
    expect(read("Mt 5:1-7:29")).toBe("40|5:1-7:29");
  });

  it("reads the end in the same chapter as an ordinary range", () => {
    const ref = parseReference("1Mo 49:14-49:15")!;
    expect(ref.endChapter).toBeUndefined();
    expect(read("1Mo 49:14-49:15")).toBe("1|49:14-49:15");
  });

  it("names nothing when the end chapter lies before the start or outside the book", () => {
    expect(parseReference("Ps 23:1-4:6")).toBeNull();
    expect(parseReference("1Mo 50:1-51:1")).toBeNull();
    expect(parseReference("1Mo 49:33-50:500")).toBeNull();
  });

  it("starts no passage across chapters with a comma or a full stop", () => {
    // „49:33, 50:2“ is a list of two passages.
    expect(parseReference("1Mo 49:33, 50:2")).toBeNull();
    expect(parseReference("Ps 3:1-4.6")).toBeNull();
  });

  it("leaves the forms that held before unchanged", () => {
    expect(read("1Mo 49:14-15")).toBe("1|49:14-49:15");
    expect(read("Judas 3-5")).toBe("65|1:3-1:5");
    expect(parseReference("1. Mose 49")!.startVerse).toBeNull();
  });

  it("formats both chapters, short and long", () => {
    const ref = parseReference("1Mo 49:33-50:2")!;
    expect(formatRef(ref, true)).toBe("1Mo 49:33-50:2");
    expect(formatRef(ref)).toBe("1. Mose 49:33-50:2");
  });

  it("reads links to a chapter file with the anchor across chapters", () => {
    expect(parseBibleLink("01 1. Mose/1. Mose 49.md#33-50:2")?.endChapter).toBe(50);
  });
});

describe("refRange", () => {
  const ref = { book: GENESIS, chapter: 49, startVerse: 33, endVerse: 2, endChapter: 50 };
  const lastVerse = (_book: unknown, chapter: number) => (chapter === 49 ? 33 : 26);

  it("cuts the passage into one piece per chapter", () => {
    expect(chapterSegments(ref, lastVerse)).toEqual([
      { chapter: 49, startVerse: 33, endVerse: 33 },
      { chapter: 50, startVerse: 1, endVerse: 2 },
    ]);
    expect(versesOf({ book: GENESIS, chapter: 4, startVerse: 25, endVerse: 1, endChapter: 6 }, (_b, c) => (c === 4 ? 26 : 32)))
      .toHaveLength(2 + 32 + 1);
  });

  it("runs the first piece to MAX_VERSE when no chapter length is known", () => {
    expect(chapterSegments(ref)[0]).toEqual({ chapter: 49, startVerse: 33, endVerse: 200 });
  });

  it("compares ends chapter first", () => {
    expect(compareEnds(ref, { book: GENESIS, chapter: 49, startVerse: 33, endVerse: 33 })).toBeGreaterThan(0);
  });
});

describe("findMentions across chapters", () => {
  it("finds the passage in running text with dash and en dash", () => {
    const [first, second] = findMentions("Vgl. 1Mo 49:33–50:2 und Jes 1:18-2:4.");
    expect([first.matchText, first.chapter, first.startVerse, first.endChapter, first.endVerse]).toEqual([
      "1Mo 49:33–50:2", 49, 33, 50, 2,
    ]);
    expect([second.matchText, second.endChapter, second.endVerse]).toEqual(["Jes 1:18-2:4", 2, 4]);
  });

  it("finds it as a wiki link, by anchor and by display text", () => {
    const mentions = findMentions("[[1. Mose 49#33-50:2]] und [[1. Mose 49#33|1Mo 49:33-50:2]]");
    expect(mentions.map((m) => [m.form, m.chapter, m.startVerse, m.endChapter, m.endVerse])).toEqual([
      ["wikilink", 49, 33, 50, 2],
      ["wikilink", 49, 33, 50, 2],
    ]);
  });

  it("keeps the chain rules: a continuation may end in another chapter", () => {
    const mentions = findMentions("Jes 1:18; 38:17-39:2");
    expect(mentions.map((m) => m.matchText)).toEqual(["Jes 1:18", "38:17-39:2"]);
    expect(mentions[1].endChapter).toBe(39);
  });

  it("keeps a comma list two passages", () => {
    const mentions = findMentions("Jes 1:18, 19:5");
    expect(mentions.map((m) => [m.chapter, m.startVerse, m.endChapter])).toEqual([
      [1, 18, undefined],
      [19, 5, undefined],
    ]);
  });

  it("falls back to the range when the end chapter names nothing", () => {
    const [mention] = findMentions("Ps 23:1-4:6");
    expect([mention.matchText, mention.endVerse, mention.endChapter]).toEqual(["Ps 23:1-4", 4, undefined]);
  });

  it("still never reaches across a line", () => {
    const mentions = findMentions("Jes 40:8-\n41:2");
    expect(mentions.map((m) => m.endChapter)).toEqual([undefined]);
  });

  it("still asks ambiguous short forms for a colon", () => {
    expect(findMentions("Termin Mi 5, 6-7:2 Uhr")).toEqual([]);
    expect(findMentions("Mi 5:6-6:2")[0].endChapter).toBe(6);
  });

  it("indexes both chapters' verses", () => {
    const [mention] = findMentions("1Mo 49:32-50:2");
    const keys = mentionKeys(mention, (_book, chapter) => (chapter === 49 ? 33 : null));
    expect(keys).toEqual(["1. Mose 49:32", "1. Mose 49:33", "1. Mose 50:1", "1. Mose 50:2"]);
    expect(spanCoversVerse(mention, GENESIS, 50, 1)).toBe(true);
    expect(spanCoversVerse(mention, GENESIS, 49, 31)).toBe(false);
  });

  it("lists the passage once in „Bibelstellen in Notiz“, apart from the single verse", () => {
    const references = buildNoteReferences(findMentions("1Mo 49:33-50:2, dann 1Mo 49:33 und [[1. Mose 49#33-50:2]]"));
    expect(references.map((r) => [formatRef(r, true), r.occurrenceCount])).toEqual([
      ["1Mo 49:33-50:2", 2],
      ["1Mo 49:33", 1],
    ]);
  });
});

const CHAPTER_49 = "# 1. Mose 49\n\n###### 32\nZweiunddreißig.\n\n###### 33\nDreiunddreißig.\n";
const CHAPTER_50 = "# 1. Mose 50\n\n###### 1\nEins.\n\n###### 2\nZwei.\n\n###### 3\nDrei.\n";

describe("embeds across chapters", () => {
  it("recognises the embed and counts its verses", () => {
    const ref = parseEmbedTarget("1. Mose 49#33-50:2")!;
    expect(ref.endChapter).toBe(50);
    expect(versesOf(ref, (_b, c) => (c === 49 ? 33 : null))).toHaveLength(3);
    expect(parseEmbedTarget("1Mo 49:33-50:2|Jakobs Tod")?.endChapter).toBe(50);
  });

  it("builds the card from two chapter files", () => {
    const vm = buildEmbedViewModel(parseEmbedTarget("1. Mose 49#33-50:2")!, CHAPTER_49, new Map([[50, CHAPTER_50]]));
    expect(vm.verses.map((v) => `${v.chapter}:${v.number} ${v.text}`)).toEqual([
      "49:33 Dreiunddreißig.",
      "50:1 Eins.",
      "50:2 Zwei.",
    ]);
    expect(vm.title).toBe("1. Mose 49:33-50:2");
    expect(vm.missing).toEqual([]);
    expect(vm.missingLater).toEqual([]);
  });

  it("says when the second chapter file is missing and promises only what it shows", () => {
    const vm = buildEmbedViewModel(parseEmbedTarget("1. Mose 49#33-50:2")!, CHAPTER_49, new Map([[50, null]]));
    expect(vm.verses.map((v) => v.number)).toEqual([33]);
    expect(vm.missingLater).toEqual(["1. Mose 50"]);
    expect(vm.title).toBe("1. Mose 49:33");
    expect(vm.ref.endChapter).toBeUndefined();
  });

  it("names a missing verse of the end chapter with its chapter", () => {
    const vm = buildEmbedViewModel(parseEmbedTarget("1. Mose 49#33-50:4")!, CHAPTER_49, new Map([[50, CHAPTER_50]]));
    expect(vm.missingLater).toEqual(["50:4"]);
    expect(vm.title).toBe("1. Mose 49:33-50:3");
  });

  it("leaves a card within one chapter as it was", () => {
    const vm = buildEmbedViewModel(parseEmbedTarget("1. Mose 49#32-33")!, CHAPTER_49);
    expect(vm.verses.map((v) => [v.chapter, v.number])).toEqual([[49, 32], [49, 33]]);
    expect(vm.missingLater).toEqual([]);
  });
});

describe("insert builders across chapters", () => {
  const ref = parseReference("1Mo 49:33-50:2")!;

  it("anchors the link on the first verse and shows the whole passage", () => {
    expect(buildLink(ref)).toBe("[[1. Mose 49#33|1Mo 49:33-50:2]]");
  });

  it("writes the embed with both chapters", () => {
    expect(buildEmbed(ref)).toBe("![[1. Mose 49#33-50:2]]");
    expect(parseEmbedTarget(buildEmbed(ref).slice(3, -2))?.endChapter).toBe(50);
  });

  it("numbers the quote's first verse of the next chapter with its chapter", () => {
    const quote = buildQuote(ref, [
      { number: 33, text: "Drei." },
      { number: 1, text: "Eins.", chapter: 50 },
      { number: 2, text: "Zwei.", chapter: 50 },
    ]);
    expect(quote.split("\n")).toEqual([
      "> [!quote] 1. Mose 49:33-50:2",
      "> **33** Drei.",
      "> **50:1** Eins.",
      "> **2** Zwei.",
    ]);
  });
});

describe("short-name commands across chapters", () => {
  it("gives the anchor form its short name", () => {
    expect(addPipesToMarkdown("[[1. Mose 49#33-50:2]]").updated).toBe("[[1. Mose 49#33-50:2|1Mo 49:33-50:2]]");
  });

  it("takes a Markdown link's label that runs into the next chapter", () => {
    const { updated } = addPipesToMarkdown("[1. Mose 49:33-50:2](1.%20Mose%2049.md#33)");
    expect(updated).toBe("[1Mo 49:33-50:2](1.%20Mose%2049.md#33)");
  });
});
