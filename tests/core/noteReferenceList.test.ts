import { describe, it, expect } from "vitest";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { findMentions, type Mention } from "../../src/core/mentionScanner";
import { buildNoteReferences } from "../../src/core/noteReferenceList";

const GENESIS = BIBLE_BOOKS[0]; // 1. Mose
const ISAIAH = BIBLE_BOOKS.find((b) => b.name === "Jesaja")!; // Jesaja

describe("buildNoteReferences", () => {
  it("collapses multiple occurrences of the same verse into one NoteReference with occurrenceCount", () => {
    const mentions: Mention[] = [
      {
        book: GENESIS,
        chapter: 49,
        startVerse: 14,
        endVerse: 14,
        matchText: "[[1. Mose 49#14]]",
        line: 1,
        offset: 0,
        form: "wikilink",
      },
      {
        book: GENESIS,
        chapter: 49,
        startVerse: 14,
        endVerse: 14,
        matchText: "1Mo 49:14",
        line: 3,
        offset: 50,
        form: "plain",
      },
      {
        book: GENESIS,
        chapter: 49,
        startVerse: 14,
        endVerse: 14,
        matchText: "1. Mose 49:14",
        line: 5,
        offset: 120,
        form: "plain",
      },
    ];

    const refs = buildNoteReferences(mentions);
    expect(refs).toHaveLength(1);
    expect(refs[0]).toEqual({
      book: GENESIS,
      chapter: 49,
      startVerse: 14,
      endVerse: 14,
      occurrenceCount: 3,
    });
  });

  it("keeps distinct verses and ranges as separate entries", () => {
    const mentions: Mention[] = [
      {
        book: GENESIS,
        chapter: 49,
        startVerse: 14,
        endVerse: 14,
        matchText: "1Mo 49:14",
        line: 1,
        offset: 0,
        form: "plain",
      },
      {
        book: GENESIS,
        chapter: 49,
        startVerse: 14,
        endVerse: 15, // Range 14-15 is distinct from single verse 14
        matchText: "1Mo 49:14-15",
        line: 2,
        offset: 20,
        form: "plain",
      },
      {
        book: ISAIAH,
        chapter: 40,
        startVerse: 8,
        endVerse: 8,
        matchText: "Jes 40:8",
        line: 3,
        offset: 40,
        form: "plain",
      },
    ];

    const refs = buildNoteReferences(mentions);
    expect(refs).toHaveLength(3);
    expect(refs[0].startVerse).toBe(14);
    expect(refs[0].endVerse).toBe(14);
    expect(refs[1].startVerse).toBe(14);
    expect(refs[1].endVerse).toBe(15);
    expect(refs[2].book.number).toBe(ISAIAH.number);
  });

  it("preserves source order of the first occurrence of each reference", () => {
    const mentions: Mention[] = [
      {
        book: ISAIAH,
        chapter: 40,
        startVerse: 8,
        endVerse: 8,
        matchText: "Jes 40:8",
        line: 1,
        offset: 5,
        form: "plain",
      },
      {
        book: GENESIS,
        chapter: 1,
        startVerse: 1,
        endVerse: 1,
        matchText: "1Mo 1:1",
        line: 2,
        offset: 30,
        form: "plain",
      },
      {
        book: ISAIAH,
        chapter: 40,
        startVerse: 8,
        endVerse: 8,
        matchText: "Jesaja 40:8",
        line: 3,
        offset: 60,
        form: "plain",
      },
    ];

    const refs = buildNoteReferences(mentions);
    expect(refs).toHaveLength(2);
    expect(refs[0].book.number).toBe(ISAIAH.number);
    expect(refs[0].occurrenceCount).toBe(2);
    expect(refs[1].book.number).toBe(GENESIS.number);
    expect(refs[1].occurrenceCount).toBe(1);
  });

  it("filters out any invalid or chapter-only references without a startVerse", () => {
    const mentionsWithInvalid: any[] = [
      {
        book: GENESIS,
        chapter: 49,
        startVerse: null,
        endVerse: null,
        matchText: "[[1. Mose 49]]",
        line: 1,
        offset: 0,
        form: "wikilink",
      },
      {
        book: GENESIS,
        chapter: 49,
        startVerse: 14,
        endVerse: 14,
        matchText: "1Mo 49:14",
        line: 2,
        offset: 20,
        form: "plain",
      },
    ];

    const refs = buildNoteReferences(mentionsWithInvalid);
    expect(refs).toHaveLength(1);
    expect(refs[0].startVerse).toBe(14);
  });

  it("integrates with findMentions: chapter-only link in text produces zero references", () => {
    const text = "Hier steht nur ein ganzes Kapitel: [[1. Mose 49]] ohne Vers.";
    const mentions = findMentions(text);
    const refs = buildNoteReferences(mentions);
    expect(refs).toHaveLength(0);
  });

  it("integrates with findMentions: captures references in YAML frontmatter (direct study notes)", () => {
    const text = `---
verse: "[[1. Mose 49#14|1Mo 49:14]]"
tags: [bible, study]
---

Gedanken zum Text.`;
    const mentions = findMentions(text);
    const refs = buildNoteReferences(mentions);
    expect(refs).toHaveLength(1);
    expect(refs[0].book.number).toBe(GENESIS.number);
    expect(refs[0].chapter).toBe(49);
    expect(refs[0].startVerse).toBe(14);
  });
});
