import { describe, it, expect } from "vitest";
import { nextChapter, previousChapter } from "../../src/core/navigation";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";

const book = (nr: number) => BIBLE_BOOKS[nr - 1];

describe("nextChapter", () => {
  it("pages on within a book", () => {
    const target = nextChapter(book(1), 1);
    expect(target?.book.number).toBe(1);
    expect(target?.chapter).toBe(2);
  });

  it("jumps into the next book at the end of one", () => {
    const target = nextChapter(book(1), 50); // 1. Mose has 50
    expect(target?.book.name).toBe("2. Mose");
    expect(target?.chapter).toBe(1);
  });

  it("jumps across the boundary between the Scriptures too", () => {
    const target = nextChapter(book(39), 4); // Maleachi 4
    expect(target?.book.name).toBe("Matthäus");
    expect(target?.chapter).toBe(1);
  });

  it("pages on from a single-chapter book", () => {
    const target = nextChapter(book(31), 1); // Obadja
    expect(target?.book.name).toBe("Jona");
    expect(target?.chapter).toBe(1);
  });

  it("stops after Offenbarung 22", () => {
    expect(nextChapter(book(66), 22)).toBeNull();
  });
});

describe("previousChapter", () => {
  it("pages back within a book", () => {
    const target = previousChapter(book(1), 2);
    expect(target?.book.number).toBe(1);
    expect(target?.chapter).toBe(1);
  });

  it("jumps to the previous book's last chapter at the start of one", () => {
    const target = previousChapter(book(2), 1); // 2. Mose 1
    expect(target?.book.name).toBe("1. Mose");
    expect(target?.chapter).toBe(50);
  });

  it("jumps back across the boundary between the Scriptures", () => {
    const target = previousChapter(book(40), 1); // Matthäus 1
    expect(target?.book.name).toBe("Maleachi");
    expect(target?.chapter).toBe(4);
  });

  it("stops before 1. Mose 1", () => {
    expect(previousChapter(book(1), 1)).toBeNull();
  });
});

describe("forward and back cancel out", () => {
  it("returns to the starting point at every book boundary", () => {
    for (const b of BIBLE_BOOKS) {
      for (const chapter of [1, b.chapters]) {
        const vor = nextChapter(b, chapter);
        if (!vor) continue;
        const back = previousChapter(vor.book, vor.chapter);
        expect(back?.book.number, `${b.name} ${chapter}`).toBe(b.number);
        expect(back?.chapter, `${b.name} ${chapter}`).toBe(chapter);
      }
    }
  });

  it("walks the whole Bible in exactly 1189 steps", () => {
    let position: { book: (typeof BIBLE_BOOKS)[number]; chapter: number } | null = {
      book: book(1),
      chapter: 1,
    };
    let schritte = 1;
    // Obergrenze verhindert eine Endlosschleife, falls die Kette bricht.
    while (schritte < 5000) {
      const followingItem = nextChapter(position!.book, position!.chapter);
      if (!followingItem) break;
      position = followingItem;
      schritte++;
    }
    expect(schritte).toBe(1189);
    expect(position?.book.name).toBe("Offenbarung");
    expect(position?.chapter).toBe(22);
  });
});

describe("nextChapter through the whole Bible", () => {
  it("visits all 1189 chapters once, in order, and stops after Offenbarung 22", () => {
    let position: { book: ReturnType<typeof book>; chapter: number } | null = { book: book(1), chapter: 1 };
    let count = 0;
    let last = position;
    while (position) {
      count++;
      last = position;
      const next = nextChapter(position.book, position.chapter);
      if (next) {
        const sameBook = next.book.number === position.book.number;
        expect(sameBook ? next.chapter : next.book.number).toBe(sameBook ? position.chapter + 1 : position.book.number + 1);
        if (!sameBook) expect(next.chapter).toBe(1);
      }
      position = next;
    }
    expect(count).toBe(1189);
    expect([last.book.number, last.chapter]).toEqual([66, 22]);
  });
});
