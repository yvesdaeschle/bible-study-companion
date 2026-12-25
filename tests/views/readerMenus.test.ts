import { describe, expect, it } from "vitest";
import { showVerseMenu, type ReaderMenuHost } from "../../src/views/readerMenus";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";

function host() {
  const shown: any[][] = [];
  const h: ReaderMenuHost = {
    win: () => ({}) as Window,
    body: () => ({}) as HTMLElement,
    showMenu: (entries) => shown.push(entries),
    verseAt: () => null,
    reference: (first, last = first) => ({ book: BIBLE_BOOKS[42], chapter: 3, startVerse: first, endVerse: last }),
    plainTextOf: () => "Erfundener Text.",
    setActiveVerse: () => {},
    copyCitation: () => {},
    attachMedium: () => {},
    copyToClipboard: () => {},
  };
  return { h, shown };
}

describe("verse menu", () => {
  it("names the overflow by the word it shows", () => {
    const { h, shown } = host();
    showVerseMenu(h, 16, {} as DOMRect);
    const overflow = shown[0].find((e: any) => e.kind === "overflow");
    expect(overflow.label).toContain(overflow.text);
  });
});
