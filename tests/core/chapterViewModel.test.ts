import { describe, it, expect } from "vitest";
import { buildChapterViewModel, TESTAMENT_LABELS, CATEGORY_LABELS } from "../../src/core/chapterViewModel";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";

const book = (nr: number) => BIBLE_BOOKS[nr - 1];

const CHAPTER = `# 1. Mose 49

[[1. Mose 48|← 1. Mose 48]] | [[1. Mose]] | [[1. Mose 50|1. Mose 50 →]]
***


###### 13
Sẹbulon wird am Meeresufer wohnen.

###### 14
Ịssachar ist ==🔴 ein Esel mit starken Knochen==, der sich hinlegt.

###### 15
Er wird ==🟢 seine Schulter beugen== und ==🔵 hart arbeiten==.
`;

describe("buildChapterViewModel", () => {
  const vm = buildChapterViewModel(book(1), 49, CHAPTER);

  it("setzt Titel und Einordnung", () => {
    expect(vm.title).toBe("1. Mose 49");
    expect(vm.testamentLabel).toBe("Hebräisch-Aramäische Schriften");
    expect(vm.categoryLabel).toBe("Pentateuch");
  });

  it("übernimmt Buch und Kapitel", () => {
    expect(vm.book.number).toBe(1);
    expect(vm.chapter).toBe(49);
  });

  it("liefert die Verse in Lesereihenfolge", () => {
    expect(vm.verses.map((v) => v.number)).toEqual([13, 14, 15]);
  });

  it("nimmt Überschrift und Navigationszeile nicht als Vers", () => {
    const everything = vm.verses.map((v) => v.plainText).join(" ");
    expect(everything).not.toContain("[[1. Mose 48");
    expect(everything).not.toContain("***");
  });
});

describe("Markierungen im Anzeigemodell", () => {
  const vm = buildChapterViewModel(book(1), 49, CHAPTER);
  const verse = (n: number) => vm.verses.find((v) => v.number === n)!;

  it("zerlegt einen Vers in unmarkierte und markierte Stücke", () => {
    expect(verse(14).segments).toEqual([
      { text: "Ịssachar ist ", plainStart: 0, plainEnd: 13, highlightIndex: -1 },
      { text: "ein Esel mit starken Knochen", color: "rot", plainStart: 13, plainEnd: 41, highlightIndex: 0 },
      { text: ", der sich hinlegt.", plainStart: 41, plainEnd: 60, highlightIndex: -1 },
    ]);
  });

  it("gibt unmarkierten Segmenten keine Farbe", () => {
    expect(verse(13).segments).toEqual([
      { text: "Sẹbulon wird am Meeresufer wohnen.", plainStart: 0, plainEnd: 34, highlightIndex: -1 },
    ]);
  });

  it("behält mehrere Markierungen mit eigenen Farben", () => {
    const colors = verse(15)
      .segments.filter((s) => s.color)
      .map((s) => s.color);
    expect(colors).toEqual(["gruen", "blau"]);
  });

  it("setzt die Segmente wieder zum reinen Verstext zusammen", () => {
    for (const v of vm.verses) {
      expect(v.segments.map((s) => s.text).join("")).toBe(v.plainText);
    }
  });

  it("lässt weder Gleichheitszeichen noch Emoji im reinen Text", () => {
    for (const v of vm.verses) {
      expect(v.plainText).not.toMatch(/==/);
      expect(v.plainText).not.toMatch(/[\u{1F534}-\u{1F7E3}]/u);
    }
  });
});

describe("Positionen zum Zurückschreiben", () => {
  it("zeigen im Quelltext auf den unveränderten Verstext", () => {
    const vm = buildChapterViewModel(book(1), 49, CHAPTER);
    for (const v of vm.verses) {
      const excerpt = CHAPTER.slice(v.textStart, v.textEnd);
      // Der Ausschnitt trägt noch die Auszeichnung, der reine Text nicht.
      expect(excerpt.length).toBeGreaterThanOrEqual(v.plainText.length);
      expect(excerpt).toContain(v.segments[0].text);
    }
  });
});

describe("Beschriftungen", () => {
  it("kennt beide Schriftenteile", () => {
    expect(TESTAMENT_LABELS.OT).toBe("Hebräisch-Aramäische Schriften");
    expect(TESTAMENT_LABELS.NT).toBe("Christliche Griechische Schriften");
  });

  it("beschriftet jede Kategorie, die in den Daten vorkommt", () => {
    const benutzte = new Set(BIBLE_BOOKS.map((b) => b.category));
    for (const kategorie of benutzte) {
      expect(CATEGORY_LABELS[kategorie], kategorie).toBeTruthy();
    }
  });

  it("ordnet Bücher beider Schriftenteile richtig ein", () => {
    expect(buildChapterViewModel(book(40), 24, "").testamentLabel).toBe(
      "Christliche Griechische Schriften",
    );
    expect(buildChapterViewModel(book(40), 24, "").categoryLabel).toBe("Evangelien");
    expect(buildChapterViewModel(book(66), 22, "").categoryLabel).toBe("Offenbarung");
  });
});

describe("Randfälle", () => {
  it("verträgt eine leere Datei", () => {
    const vm = buildChapterViewModel(book(1), 1, "");
    expect(vm.verses).toEqual([]);
    expect(vm.title).toBe("1. Mose 1");
  });

  it("verträgt eine Datei ganz ohne Verse", () => {
    const vm = buildChapterViewModel(book(1), 1, "# Überschrift\n\nNur Fliesstext.\n");
    expect(vm.verses).toEqual([]);
  });
});

describe("Positionen der Segmente", () => {
  const vm = buildChapterViewModel(book(1), 49, CHAPTER);

  it("schliessen lückenlos aneinander an", () => {
    for (const v of vm.verses) {
      let expected = 0;
      for (const s of v.segments) {
        expect(s.plainStart).toBe(expected);
        expect(s.plainEnd - s.plainStart).toBe(s.text.length);
        expected = s.plainEnd;
      }
      expect(expected).toBe(v.plainText.length);
    }
  });

  it("zeigen im Klartext auf denselben Wortlaut", () => {
    for (const v of vm.verses) {
      for (const s of v.segments) {
        expect(v.plainText.slice(s.plainStart, s.plainEnd)).toBe(s.text);
      }
    }
  });

  it("nummerieren die Markierungen fortlaufend ab null", () => {
    const v15 = vm.verses.find((v) => v.number === 15)!;
    const indizes = v15.segments.filter((s) => s.color).map((s) => s.highlightIndex);
    expect(indizes).toEqual([0, 1]);
    expect(v15.segments.filter((s) => !s.color).every((s) => s.highlightIndex === -1)).toBe(true);
  });
});
