import { describe, it, expect } from "vitest";
import { parseEmbedTarget } from "../../src/core/embedParser";

const short = (target: string) => {
  const r = parseEmbedTarget(target);
  return r ? `${r.book.number}|${r.chapter}|${r.startVerse}|${r.endVerse}` : null;
};

describe("parseEmbedTarget", () => {
  it("recognises the main convention with a hash", () => {
    expect(short("1. Mose 49#14-15")).toBe("1|49|14|15");
  });

  it("recognises a single verse", () => {
    expect(short("Matthäus 24#14")).toBe("40|24|14|14");
  });

  it("recognises short names with a colon", () => {
    expect(short("1Mo 49:14-15")).toBe("1|49|14|15");
  });

  it("recognises foreign-language aliases", () => {
    expect(short("Genesis 49#14-15")).toBe("1|49|14|15");
    expect(short("gen 49:14")).toBe("1|49|14|14");
  });

  it("recognises the German comma form", () => {
    expect(short("1. Mose 49,14")).toBe("1|49|14|14");
  });

  it("cuts off display text", () => {
    expect(short("1. Mose 49#14-15|Issachar")).toBe("1|49|14|15");
  });

  it("recognises single-chapter books", () => {
    expect(short("Judas 1#3")).toBe("65|1|3|3");
  });

  it("leaves an embed with no verse alone", () => {
    // Obsidian should go on embedding the whole chapter itself.
    expect(parseEmbedTarget("1. Mose 49")).toBeNull();
    expect(parseEmbedTarget("1. Mose")).toBeNull();
  });

  it("leaves ordinary notes alone", () => {
    expect(parseEmbedTarget("Issachar war bereit")).toBeNull();
    expect(parseEmbedTarget("Andere Notiz#Überschrift")).toBeNull();
    expect(parseEmbedTarget("Bild.png")).toBeNull();
    expect(parseEmbedTarget("")).toBeNull();
  });

  it("leaves block references alone", () => {
    expect(parseEmbedTarget("Notiz#^abc123")).toBeNull();
  });

  it("refuses a chapter past the end of the book", () => {
    expect(parseEmbedTarget("1. Mose 51#1")).toBeNull();
  });
});

describe("parseEmbedTarget — comma-separated verse lists", () => {
  it("parses Psalm 77#1-2, 4 as disjoint ranges in reading order", () => {
    const ref = parseEmbedTarget("Psalm 77#1-2, 4");
    expect(ref).toMatchObject({
      book: { number: 19 },
      chapter: 77,
      startVerse: 1,
      endVerse: 2,
      ranges: [
        { start: 1, end: 2 },
        { start: 4, end: 4 },
      ],
    });
  });

  it("handles colons, German commas, dashes, aliases and extra spaces", () => {
    expect(parseEmbedTarget("Ps 77:1-2, 4")?.ranges).toEqual([
      { start: 1, end: 2 },
      { start: 4, end: 4 },
    ]);
    expect(parseEmbedTarget("Psalm 77#1–2, 4—6 | Notiz")?.ranges).toEqual([
      { start: 1, end: 2 },
      { start: 4, end: 6 },
    ]);
    expect(parseEmbedTarget("1. Mose 49,14,16")?.ranges).toEqual([
      { start: 14, end: 14 },
      { start: 16, end: 16 },
    ]);
    expect(parseEmbedTarget("Ps 77#1 , 3 , 5")?.ranges).toEqual([
      { start: 1, end: 1 },
      { start: 3, end: 3 },
      { start: 5, end: 5 },
    ]);
  });

  it("sorts out-of-order lists and merges overlapping or adjacent ranges", () => {
    expect(parseEmbedTarget("Psalm 77#4, 1-2")?.ranges).toEqual([
      { start: 1, end: 2 },
      { start: 4, end: 4 },
    ]);
    expect(parseEmbedTarget("Psalm 77#1-2, 3")).toMatchObject({
      chapter: 77,
      startVerse: 1,
      endVerse: 3,
    });
    expect(parseEmbedTarget("Psalm 77#1-2, 3")?.ranges).toBeUndefined();
    expect(parseEmbedTarget("Psalm 77#1-3, 2-4")).toMatchObject({
      startVerse: 1,
      endVerse: 4,
    });
    expect(parseEmbedTarget("Psalm 77#1, 2, 4")?.ranges).toEqual([
      { start: 1, end: 2 },
      { start: 4, end: 4 },
    ]);
  });

  it("supports single-chapter books including Judas#1, 3", () => {
    expect(parseEmbedTarget("Judas#1, 3")).toMatchObject({
      book: { number: 65 },
      chapter: 1,
      startVerse: 1,
      endVerse: 1,
      ranges: [
        { start: 1, end: 1 },
        { start: 3, end: 3 },
      ],
    });
    expect(parseEmbedTarget("Judas#1, 2")).toMatchObject({
      book: { number: 65 },
      chapter: 1,
      startVerse: 1,
      endVerse: 2,
    });
    expect(parseEmbedTarget("Judas#1, 2")?.ranges).toBeUndefined();
    expect(parseEmbedTarget("2. Johannes#1-2, 4")?.ranges).toEqual([
      { start: 1, end: 2 },
      { start: 4, end: 4 },
    ]);
    expect(parseEmbedTarget("Judas 1, 3-5")?.ranges).toEqual([
      { start: 1, end: 1 },
      { start: 3, end: 5 },
    ]);
  });

  it("rejects invalid lists and cross-chapter comma lists", () => {
    expect(parseEmbedTarget("Psalm 77#1-2,")).toBeNull();
    expect(parseEmbedTarget("Psalm 77#1-2,,4")).toBeNull();
    expect(parseEmbedTarget("Psalm 77#2-1, 4")).toBeNull();
    expect(parseEmbedTarget("Psalm 77#0, 4")).toBeNull();
    expect(parseEmbedTarget("Psalm 77#1-2, 201")).toBeNull();
    expect(parseEmbedTarget("1. Mose 49#33-50:2, 50:4")).toBeNull();
    expect(parseEmbedTarget("Notiz#1-2, 4")).toBeNull();
    expect(parseEmbedTarget("1. Mose -1#1-2, 4")).toBeNull();
  });
});
