import { describe, it, expect } from "vitest";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import type { Mention } from "../../src/core/mentionScanner";
import { groupMentionsByLane, type HeadingEntry } from "../../src/core/mentionLanes";

const GENESIS = BIBLE_BOOKS[0]; // 1. Mose
const JOHN = BIBLE_BOOKS.find((b) => b.name === "Johannes")!; // Johannes
const ROMANS = BIBLE_BOOKS.find((b) => b.name === "Römer")!; // Römer

describe("groupMentionsByLane", () => {
  it("returns empty array when mentions is empty or null", () => {
    expect(groupMentionsByLane([])).toEqual([]);
    expect(groupMentionsByLane([], [{ text: "Kapitel", level: 2, line: 1 }])).toEqual([]);
  });

  it("puts all mentions into implicit lane (heading: null) when there are no headings", () => {
    const mentions: Mention[] = [
      {
        book: GENESIS,
        chapter: 1,
        startVerse: 1,
        endVerse: 1,
        matchText: "1Mo 1:1",
        line: 2,
        offset: 10,
        form: "plain",
      },
    ];

    const lanes = groupMentionsByLane(mentions, []);
    expect(lanes).toHaveLength(1);
    expect(lanes[0].heading).toBeNull();
    expect(lanes[0].level).toBeNull();
    expect(lanes[0].refs).toHaveLength(1);
    expect(lanes[0].refs[0].startVerse).toBe(1);
  });

  it("ignores H1 headings and puts mentions in null lane if no H2/H3 exist", () => {
    const headings: any[] = [
      { text: "Titel der Notiz", level: 1, line: 1 },
    ];
    const mentions: Mention[] = [
      {
        book: JOHN,
        chapter: 3,
        startVerse: 16,
        endVerse: 16,
        matchText: "Joh 3:16",
        line: 5,
        offset: 50,
        form: "plain",
      },
    ];

    const lanes = groupMentionsByLane(mentions, headings);
    expect(lanes).toHaveLength(1);
    expect(lanes[0].heading).toBeNull();
    expect(lanes[0].level).toBeNull();
    expect(lanes[0].refs[0].book.name).toBe("Johannes");
  });

  it("groups mentions into H2 lane", () => {
    const headings: HeadingEntry[] = [
      { text: "Predigt", level: 2, line: 10 },
    ];
    const mentions: Mention[] = [
      {
        book: JOHN,
        chapter: 3,
        startVerse: 16,
        endVerse: 16,
        matchText: "Joh 3:16",
        line: 12,
        offset: 100,
        form: "plain",
      },
      {
        book: JOHN,
        chapter: 3,
        startVerse: 17,
        endVerse: 17,
        matchText: "Joh 3:17",
        line: 15,
        offset: 150,
        form: "plain",
      },
    ];

    const lanes = groupMentionsByLane(mentions, headings);
    expect(lanes).toHaveLength(1);
    expect(lanes[0].heading).toBe("Predigt");
    expect(lanes[0].level).toBe(2);
    expect(lanes[0].refs).toHaveLength(2);
  });

  it("handles mentions before first heading as pre-heading null-lane, followed by H2 and H3 lanes", () => {
    const headings: HeadingEntry[] = [
      { text: "Hauptteil", level: 2, line: 10 },
      { text: "Unterpunkt", level: 3, line: 20 },
    ];
    const mentions: Mention[] = [
      {
        book: GENESIS,
        chapter: 1,
        startVerse: 1,
        endVerse: 1,
        matchText: "1Mo 1:1",
        line: 3,
        offset: 15,
        form: "plain",
      },
      {
        book: JOHN,
        chapter: 3,
        startVerse: 16,
        endVerse: 16,
        matchText: "Joh 3:16",
        line: 12,
        offset: 120,
        form: "plain",
      },
      {
        book: ROMANS,
        chapter: 8,
        startVerse: 1,
        endVerse: 1,
        matchText: "Röm 8:1",
        line: 25,
        offset: 250,
        form: "plain",
      },
    ];

    const lanes = groupMentionsByLane(mentions, headings);
    expect(lanes).toHaveLength(3);

    expect(lanes[0].heading).toBeNull();
    expect(lanes[0].refs[0].book.name).toBe("1. Mose");

    expect(lanes[1].heading).toBe("Hauptteil");
    expect(lanes[1].level).toBe(2);
    expect(lanes[1].refs[0].book.name).toBe("Johannes");

    expect(lanes[2].heading).toBe("Unterpunkt");
    expect(lanes[2].level).toBe(3);
    expect(lanes[2].refs[0].book.name).toBe("Römer");
  });

  it("omits empty heading lanes when a heading has no mentions", () => {
    const headings: HeadingEntry[] = [
      { text: "Einleitung", level: 2, line: 5 },
      { text: "Schriftlesung", level: 2, line: 15 },
      { text: "Schluss", level: 2, line: 30 },
    ];
    const mentions: Mention[] = [
      {
        book: JOHN,
        chapter: 3,
        startVerse: 16,
        endVerse: 16,
        matchText: "Joh 3:16",
        line: 18,
        offset: 180,
        form: "plain",
      },
    ];

    const lanes = groupMentionsByLane(mentions, headings);
    expect(lanes).toHaveLength(1);
    expect(lanes[0].heading).toBe("Schriftlesung");
  });

  it("allows the same reference to appear in multiple lanes with per-lane occurrence count", () => {
    const headings: HeadingEntry[] = [
      { text: "Predigt", level: 2, line: 10 },
      { text: "Gebet", level: 2, line: 30 },
    ];
    const mentions: Mention[] = [
      {
        book: JOHN,
        chapter: 3,
        startVerse: 16,
        endVerse: 16,
        matchText: "Joh 3:16",
        line: 12,
        offset: 120,
        form: "plain",
      },
      {
        book: JOHN,
        chapter: 3,
        startVerse: 16,
        endVerse: 16,
        matchText: "Joh 3:16",
        line: 15,
        offset: 150,
        form: "plain",
      },
      {
        book: JOHN,
        chapter: 3,
        startVerse: 16,
        endVerse: 16,
        matchText: "Joh 3:16",
        line: 35,
        offset: 350,
        form: "plain",
      },
    ];

    const lanes = groupMentionsByLane(mentions, headings);
    expect(lanes).toHaveLength(2);

    expect(lanes[0].heading).toBe("Predigt");
    expect(lanes[0].refs).toHaveLength(1);
    expect(lanes[0].refs[0].occurrenceCount).toBe(2);

    expect(lanes[1].heading).toBe("Gebet");
    expect(lanes[1].refs).toHaveLength(1);
    expect(lanes[1].refs[0].occurrenceCount).toBe(1);
  });
});

describe("groupMentionsByLane — critique 4.9", () => {
  const at = (line: number): Mention => ({ book: JOHN, chapter: 3, startVerse: 16, endVerse: 16, matchText: "Joh 3:16", line, offset: line * 10, form: "plain" });

  it("names the part before the first section after the H1 above it", () => {
    const lanes = groupMentionsByLane([at(3), at(9)], [{ text: "Gedanken", level: 2, line: 7 }], "Studium");
    expect(lanes[0].heading).toBeNull();
    expect(lanes[0].title).toBe("Studium");
    expect(lanes[1].title).toBeUndefined();
  });
});
