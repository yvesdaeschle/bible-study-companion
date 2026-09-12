import { describe, it, expect } from "vitest";
import { nextChapter, previousChapter, absoluteChapterIndex } from "../../src/core/navigation";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";

const book = (nr: number) => BIBLE_BOOKS[nr - 1];

describe("nextChapter", () => {
  it("blättert innerhalb eines Buches weiter", () => {
    const target = nextChapter(book(1), 1);
    expect(target?.book.number).toBe(1);
    expect(target?.chapter).toBe(2);
  });

  it("springt am Buchende ins nächste Buch", () => {
    const target = nextChapter(book(1), 50); // 1. Mose hat 50
    expect(target?.book.name).toBe("2. Mose");
    expect(target?.chapter).toBe(1);
  });

  it("springt auch über die Schriftengrenze", () => {
    const target = nextChapter(book(39), 4); // Maleachi 4
    expect(target?.book.name).toBe("Matthäus");
    expect(target?.chapter).toBe(1);
  });

  it("springt von einem Einkapitel-Buch weiter", () => {
    const target = nextChapter(book(31), 1); // Obadja
    expect(target?.book.name).toBe("Jona");
    expect(target?.chapter).toBe(1);
  });

  it("endet nach Offenbarung 22", () => {
    expect(nextChapter(book(66), 22)).toBeNull();
  });
});

describe("previousChapter", () => {
  it("blättert innerhalb eines Buches zurück", () => {
    const target = previousChapter(book(1), 2);
    expect(target?.book.number).toBe(1);
    expect(target?.chapter).toBe(1);
  });

  it("springt am Buchanfang ins letzte Kapitel des Vorgängers", () => {
    const target = previousChapter(book(2), 1); // 2. Mose 1
    expect(target?.book.name).toBe("1. Mose");
    expect(target?.chapter).toBe(50);
  });

  it("springt über die Schriftengrenze zurück", () => {
    const target = previousChapter(book(40), 1); // Matthäus 1
    expect(target?.book.name).toBe("Maleachi");
    expect(target?.chapter).toBe(4);
  });

  it("endet vor 1. Mose 1", () => {
    expect(previousChapter(book(1), 1)).toBeNull();
  });
});

describe("Vor und zurück heben sich auf", () => {
  it("führt an jeder Buchgrenze wieder zum Ausgangspunkt", () => {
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

  it("durchläuft die ganze Bibel in genau 1189 Schritten", () => {
    let position: { book: (typeof BIBLE_BOOKS)[number]; chapter: number } | null = {
      book: book(1),
      chapter: 1,
    };
    let schritte = 1;
    // Obergrenze verhindert eine Endlosschleife, falls die Kette bricht.
    while (schritte < 5000) {
      const naechstes = nextChapter(position!.book, position!.chapter);
      if (!naechstes) break;
      position = naechstes;
      schritte++;
    }
    expect(schritte).toBe(1189);
    expect(position?.book.name).toBe("Offenbarung");
    expect(position?.chapter).toBe(22);
  });
});

describe("absoluteChapterIndex", () => {
  it("beginnt bei 1", () => {
    expect(absoluteChapterIndex(book(1), 1)).toBe(1);
  });

  it("zählt über Buchgrenzen weiter", () => {
    expect(absoluteChapterIndex(book(1), 50)).toBe(50);
    expect(absoluteChapterIndex(book(2), 1)).toBe(51);
  });

  it("endet bei 1189", () => {
    expect(absoluteChapterIndex(book(66), 22)).toBe(1189);
  });

  it("wächst mit jedem Schritt um genau eins", () => {
    let position = { book: book(1), chapter: 1 };
    let before = absoluteChapterIndex(position.book, position.chapter);
    for (let i = 0; i < 200; i++) {
      const naechstes = nextChapter(position.book, position.chapter);
      if (!naechstes) break;
      position = naechstes;
      const jetzt = absoluteChapterIndex(position.book, position.chapter);
      expect(jetzt).toBe(before + 1);
      before = jetzt;
    }
  });
});
