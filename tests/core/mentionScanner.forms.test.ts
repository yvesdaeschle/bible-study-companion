import { describe, expect, it } from "vitest";
import { bestOf } from "../__tests__/support/timing";
import { findMentions } from "../../src/core/mentionScanner";

/**
 * Spellings the review found missing in the owner's vault (M1–M4). All text
 * is invented; only the shapes are taken from the count.
 */

const found = (text: string, options = {}) =>
  findMentions(text, options).map((m) => `${m.book.shortName} ${m.chapter}:${m.startVerse}${m.endVerse !== m.startVerse ? `-${m.endVerse}` : ""} [${m.matchText}]`);

describe("single-chapter books without a chapter (M2)", () => {
  it("reads the forms the plugin itself writes", () => {
    expect(found("Siehe Judas 5.")).toEqual(["Jud 1:5 [Judas 5]"]);
    expect(found("Vgl. Jud 5 und Ob 3.")).toEqual(["Jud 1:5 [Jud 5]", "Ob 1:3 [Ob 3]"]);
    expect(found("(2Joh 7)")).toEqual(["2Jo 1:7 [2Joh 7]"]);
    expect(found("Phlm 10 sagt es")).toEqual(["Phm 1:10 [Phlm 10]"]);
    expect(found("Lies 2. Johannes 7.")).toEqual(["2Jo 1:7 [2. Johannes 7]"]);
  });

  it("reads a range and a comma pair like the other books", () => {
    expect(found("Jud 20-23")).toEqual(["Jud 1:20-23 [Jud 20-23]"]);
    expect(found("Jud 5, 6")).toEqual(["Jud 1:5-6 [Jud 5, 6]"]);
    expect(found("Phlm 8, 21.")).toEqual(["Phm 1:8 [Phlm 8]"]);
  });

  it("leaves what is no reference alone", () => {
    expect(found("ob 3 Leute kommen")).toEqual([]);
    expect(found("Ob 3 Leute kommen, weiß ich nicht.")).toEqual([]);
    expect(found("Judas 30 Silberstücke")).toEqual([]);
    expect(found("Jud 26"), "Jude has 25 verses").toEqual([]);
    expect(found("Judas 5 Brüder")).toEqual([]);
    expect(found("Siehe Judas 5 und Ob 3 dazu.")).toEqual(["Jud 1:5 [Judas 5]", "Ob 1:3 [Ob 3]"]);
  });

  it("still reads chapter and verse, and does not read a chapter:verse twice", () => {
    expect(found("Jud 1:5")).toEqual(["Jud 1:5 [Jud 1:5]"]);
    expect(found("Jud 5:3")).toEqual([]);
    expect(found("[[Judas#5|Jud 5]]")).toEqual(["Jud 1:5 [[[Judas#5|Jud 5]]]"]);
  });
});

describe("a book number Obsidian escaped (M4)", () => {
  it("reads „1\\. Mose 3:4“ at the start of a line", () => {
    expect(found("Text\n1\\. Mose 3:4 - Gedanke")).toEqual(["1Mo 3:4 [1\\. Mose 3:4]"]);
    expect(found("2\\. Kor. 12:9")).toEqual(["2Ko 12:9 [2\\. Kor. 12:9]"]);
  });

  it("keeps a list number in front of a book without one apart", () => {
    expect(found("1. Spr 3:5")).toEqual(["Spr 3:5 [Spr 3:5]"]);
    expect(found("1Sa 17:45, 1Ti 2:5, 2Ch 7:14, 2Ko 4:4")).toHaveLength(4);
  });
});

describe("a reference alone in inline code (M3)", () => {
  it("counts when the code holds nothing but the reference", () => {
    expect(found("Merkvers: `Joh 3:16` lernen")).toEqual(["Joh 3:16 [Joh 3:16]"]);
    expect(found("`1. Mose 1:1-3`")).toEqual(["1Mo 1:1-3 [1. Mose 1:1-3]"]);
  });

  it("does not count longer code or code blocks", () => {
    expect(found("`parse(\"Joh 3:16\")`")).toEqual([]);
    expect(found("```\nJoh 3:16\n```")).toEqual([]);
    expect(found("`Joh 3:16 ist ein Beispiel`")).toEqual([]);
  });
});

describe("references in chosen properties (M1)", () => {
  const NOTE = "---\ntagestext: Joh 3:16\nthema: Röm 12:2\nquellen:\n  - Ps 23:1\n  - \"[[Jesaja 40#31]]\"\n---\nText ohne Stelle.\n";

  it("skips the frontmatter unless a property is named", () => {
    expect(found(NOTE, { skipFrontmatter: true })).toEqual([]);
  });

  it("reads the named properties, plain values and list items", () => {
    const hits = findMentions(NOTE, { skipFrontmatter: true, properties: ["tagestext", "quellen"] });
    expect(hits.map((m) => `${m.book.shortName} ${m.chapter}:${m.startVerse} ${m.property}`)).toEqual([
      "Joh 3:16 tagestext",
      "Ps 23:1 quellen",
      "Jes 40:31 quellen",
    ]);
  });

  it("finds nothing for a property that is not there", () => {
    expect(findMentions(NOTE, { skipFrontmatter: true, properties: ["fehlt"] })).toEqual([]);
  });
});

describe("what looks like a reference and is not (review 31.10.)", () => {
  it("reads a time as a time, and a word written small as that word", () => {
    expect(found("Treffen am 5:10 Uhr im Saal")).toEqual([]);
    expect(found("Am 9:15 Uhr geht es los")).toEqual([]);
    expect(found("mi 7:18")).toEqual([]);
    expect(found("Am 5:10")).toEqual(["Am 5:10 [Am 5:10]"]);
  });

  it("reads „Ob“ opening a sentence as the word, inside one as the book", () => {
    expect(found("Ob 3 von ihnen kommen?")).toEqual([]);
    expect(found("Das war gut. Ob 5 oder 6 kommen?")).toEqual([]);
    expect(found("Siehe auch Ob 3 dazu.")).toEqual(["Ob 1:3 [Ob 3]"]);
    expect(found("Judas 3 mal gesehen")).toEqual([]);
    expect(found("Judas 5 sagt es.")).toEqual(["Jud 1:5 [Judas 5]"]);
  });

  it("knows the non-breaking hyphen and the thin spaces of typeset text", () => {
    expect(found("Joh 3:16‑18")).toEqual(["Joh 3:16-18 [Joh 3:16‑18]"]);
    expect(found("Joh 3:16")).toEqual(["Joh 3:16 [Joh 3:16]"]);
    expect(found("1. 1Kor")).toEqual([]);
    expect(found("1. Kor 13:4")).toEqual(["1Ko 13:4 [1. Kor 13:4]"]);
  });
});

describe("findMentions — what a single line must not cost", () => {
  it("does not go quadratic on links that never close", () => {
    expect(findMentions("[[a".repeat(20_000))).toEqual([]);
  }, 60_000);

  // Only in `npm run test:perf` (see mentionScanner.test.ts). The old expression took 1.3 s here.
  it.runIf(process.env.BSC_PERF === "1")("[perf] needs under 300 ms for 20000 links that never close (best of three)", { timeout: 60_000 }, () => {
    const text = "[[a".repeat(20_000);
    expect(bestOf(3, () => void findMentions(text))).toBeLessThan(300);
  });
});
