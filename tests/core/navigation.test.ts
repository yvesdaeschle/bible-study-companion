import { describe, it, expect } from "vitest";
import { nextChapter, previousChapter, absoluteChapterIndex } from "../../src/core/navigation";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";

const buch = (nr: number) => BIBLE_BOOKS[nr - 1];

describe("nextChapter", () => {
  it("blättert innerhalb eines Buches weiter", () => {
    const ziel = nextChapter(buch(1), 1);
    expect(ziel?.book.number).toBe(1);
    expect(ziel?.chapter).toBe(2);
  });

  it("springt am Buchende ins nächste Buch", () => {
    const ziel = nextChapter(buch(1), 50); // 1. Mose hat 50
    expect(ziel?.book.name).toBe("2. Mose");
    expect(ziel?.chapter).toBe(1);
  });

  it("springt auch über die Schriftengrenze", () => {
    const ziel = nextChapter(buch(39), 4); // Maleachi 4
    expect(ziel?.book.name).toBe("Matthäus");
    expect(ziel?.chapter).toBe(1);
  });

  it("springt von einem Einkapitel-Buch weiter", () => {
    const ziel = nextChapter(buch(31), 1); // Obadja
    expect(ziel?.book.name).toBe("Jona");
    expect(ziel?.chapter).toBe(1);
  });

  it("endet nach Offenbarung 22", () => {
    expect(nextChapter(buch(66), 22)).toBeNull();
  });
});

describe("previousChapter", () => {
  it("blättert innerhalb eines Buches zurück", () => {
    const ziel = previousChapter(buch(1), 2);
    expect(ziel?.book.number).toBe(1);
    expect(ziel?.chapter).toBe(1);
  });

  it("springt am Buchanfang ins letzte Kapitel des Vorgängers", () => {
    const ziel = previousChapter(buch(2), 1); // 2. Mose 1
    expect(ziel?.book.name).toBe("1. Mose");
    expect(ziel?.chapter).toBe(50);
  });

  it("springt über die Schriftengrenze zurück", () => {
    const ziel = previousChapter(buch(40), 1); // Matthäus 1
    expect(ziel?.book.name).toBe("Maleachi");
    expect(ziel?.chapter).toBe(4);
  });

  it("endet vor 1. Mose 1", () => {
    expect(previousChapter(buch(1), 1)).toBeNull();
  });
});

describe("Vor und zurück heben sich auf", () => {
  it("führt an jeder Buchgrenze wieder zum Ausgangspunkt", () => {
    for (const b of BIBLE_BOOKS) {
      for (const kapitel of [1, b.chapters]) {
        const vor = nextChapter(b, kapitel);
        if (!vor) continue;
        const zurueck = previousChapter(vor.book, vor.chapter);
        expect(zurueck?.book.number, `${b.name} ${kapitel}`).toBe(b.number);
        expect(zurueck?.chapter, `${b.name} ${kapitel}`).toBe(kapitel);
      }
    }
  });

  it("durchläuft die ganze Bibel in genau 1189 Schritten", () => {
    let position: { book: (typeof BIBLE_BOOKS)[number]; chapter: number } | null = {
      book: buch(1),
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
    expect(absoluteChapterIndex(buch(1), 1)).toBe(1);
  });

  it("zählt über Buchgrenzen weiter", () => {
    expect(absoluteChapterIndex(buch(1), 50)).toBe(50);
    expect(absoluteChapterIndex(buch(2), 1)).toBe(51);
  });

  it("endet bei 1189", () => {
    expect(absoluteChapterIndex(buch(66), 22)).toBe(1189);
  });

  it("wächst mit jedem Schritt um genau eins", () => {
    let position = { book: buch(1), chapter: 1 };
    let vorher = absoluteChapterIndex(position.book, position.chapter);
    for (let i = 0; i < 200; i++) {
      const naechstes = nextChapter(position.book, position.chapter);
      if (!naechstes) break;
      position = naechstes;
      const jetzt = absoluteChapterIndex(position.book, position.chapter);
      expect(jetzt).toBe(vorher + 1);
      vorher = jetzt;
    }
  });
});
