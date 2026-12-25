import { describe, it, expect } from "vitest";
import {
  verseMenu,
  selectionMenu,
  quoteWithSource,
  type PopoverEntry,
} from "../../src/core/menus";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import type { ScriptureRef } from "../../src/core/types";

const MOSE = BIBLE_BOOKS[0];
const REF: ScriptureRef = { book: MOSE, chapter: 49, startVerse: 14, endVerse: 14 };

function labelsOf(entries: PopoverEntry[]): string[] {
  return entries.map((e) => e.label);
}

function button(entries: PopoverEntry[], label: string) {
  for (const e of entries) {
    if (e.kind === "icon" && e.label === label) return e;
    if (e.kind === "overflow") {
      const match = e.actions.find((a) => a.label === label);
      if (match) return match;
    }
  }
  throw new Error(`no button „${label}“`);
}

describe("verseMenu — click on the verse number", () => {
  function build(log: string[] = []) {
    return {
      log,
      entries: verseMenu({
        reference: REF,
        attachMedium: () => log.push("medium"),
        copyToClipboard: (text, message) => log.push(`kopiere:${text}|${message}`),
      }),
    };
  }

  it("leads with copying; media and link sit behind „Mehr“", () => {
    const entries = build().entries;
    expect(labelsOf(entries)).toEqual([
      "Mit Quellenangabe kopieren",
      "Mehr: Datei anhängen, Link kopieren",
    ]);
    const overflow = entries.find((e) => e.kind === "overflow");
    expect(overflow).toBeDefined();
    if (overflow && overflow.kind === "overflow") {
      expect(overflow.text, "the menu needs a word, not a bare symbol").toBe("Mehr");
      expect(overflow.actions.map((a) => a.label)).toEqual([
        "Datei oder Bild anhängen",
        "Link kopieren",
      ]);
    }
  });

  it("copies the citation when clicking Mit Quellenangabe kopieren with verseText", () => {
    const log: string[] = [];
    const entries = verseMenu({
      reference: REF,
      verseText: "Beispielvers vierzehn aus dem Testkapitel.",
      attachMedium: () => {},
      copyToClipboard: (text, message) => log.push(`kopiere:${text}|${message}`),
    });
    button(entries, "Mit Quellenangabe kopieren").run();
    expect(log[0]).toBe(
      "kopiere:„Beispielvers vierzehn aus dem Testkapitel.“ — 1. Mose 49:14|Vers 14 mit Quellenangabe kopiert.",
    );
  });

  it("invokes copyQuoteCmd when provided", () => {
    let quoteCalled = false;
    const entries = verseMenu({
      reference: REF,
      copyQuoteCmd: () => {
        quoteCalled = true;
      },
      attachMedium: () => {},
      copyToClipboard: () => {},
    });
    button(entries, "Mit Quellenangabe kopieren").run();
    expect(quoteCalled).toBe(true);
  });

  it("copies the same link the quick-insert modal inserts", () => {
    const { log, entries } = build();
    button(entries, "Link kopieren").run();

    expect(log[0]).toBe(
      "kopiere:[[1. Mose 49#14|1Mo 49:14]]|Kopiert: [[1. Mose 49#14|1Mo 49:14]]",
    );
  });

  it("attaches media from the overflow menu", () => {
    const { log, entries } = build();
    button(entries, "Datei oder Bild anhängen").run();
    expect(log).toEqual(["medium"]);
  });
});

describe("selectionMenu — text selected inside the verse", () => {
  function build(selection = "ein kurzer Beispielauszug") {
    const log: string[] = [];
    return {
      log,
      entries: selectionMenu({
        reference: REF,
        selection,
        copyToClipboard: (text, message) => log.push(`kopiere:${text}|${message}`),
      }),
    };
  }

  it("offers copying a quote with its source", () => {
    expect(labelsOf(build().entries)).toEqual(["Mit Quellenangabe kopieren"]);
  });

  it("copies the excerpt with source", () => {
    const { log, entries } = build();
    button(entries, "Mit Quellenangabe kopieren").run();

    expect(log[0]).toBe(
      "kopiere:„ein kurzer Beispielauszug“ — 1. Mose 49:14|Mit Quellenangabe kopiert.",
    );
  });
});

describe("quoteWithSource", () => {
  it("uses German quotation marks with the source behind", () => {
    expect(quoteWithSource("Beispieltext", REF)).toBe("„Beispieltext“ — 1. Mose 49:14");
  });

  it("writes a consecutive verse range with a comma", () => {
    const area: ScriptureRef = { book: MOSE, chapter: 49, startVerse: 14, endVerse: 15 };
    expect(quoteWithSource("x", area)).toBe("„x“ — 1. Mose 49:14, 15");
  });
});
