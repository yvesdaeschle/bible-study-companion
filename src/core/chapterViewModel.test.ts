import { describe, it, expect } from "vitest";
import { buildChapterViewModel, TESTAMENT_LABELS, CATEGORY_LABELS } from "./chapterViewModel";
import { BIBLE_BOOKS } from "../data/bibleBooks";

const buch = (nr: number) => BIBLE_BOOKS[nr - 1];

const KAPITEL = `# 1. Mose 49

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
  const vm = buildChapterViewModel(buch(1), 49, KAPITEL);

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
    const alles = vm.verses.map((v) => v.plainText).join(" ");
    expect(alles).not.toContain("[[1. Mose 48");
    expect(alles).not.toContain("***");
  });
});

describe("Markierungen im Anzeigemodell", () => {
  const vm = buildChapterViewModel(buch(1), 49, KAPITEL);
  const vers = (n: number) => vm.verses.find((v) => v.number === n)!;

  it("zerlegt einen Vers in unmarkierte und markierte Stücke", () => {
    expect(vers(14).segments).toEqual([
      { text: "Ịssachar ist " },
      { text: "ein Esel mit starken Knochen", color: "rot" },
      { text: ", der sich hinlegt." },
    ]);
  });

  it("gibt unmarkierten Segmenten keine Farbe", () => {
    expect(vers(13).segments).toEqual([{ text: "Sẹbulon wird am Meeresufer wohnen." }]);
  });

  it("behält mehrere Markierungen mit eigenen Farben", () => {
    const farben = vers(15)
      .segments.filter((s) => s.color)
      .map((s) => s.color);
    expect(farben).toEqual(["gruen", "blau"]);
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
    const vm = buildChapterViewModel(buch(1), 49, KAPITEL);
    for (const v of vm.verses) {
      const ausschnitt = KAPITEL.slice(v.textStart, v.textEnd);
      // Der Ausschnitt trägt noch die Auszeichnung, der reine Text nicht.
      expect(ausschnitt.length).toBeGreaterThanOrEqual(v.plainText.length);
      expect(ausschnitt).toContain(v.segments[0].text);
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
    expect(buildChapterViewModel(buch(40), 24, "").testamentLabel).toBe(
      "Christliche Griechische Schriften",
    );
    expect(buildChapterViewModel(buch(40), 24, "").categoryLabel).toBe("Evangelien");
    expect(buildChapterViewModel(buch(66), 22, "").categoryLabel).toBe("Offenbarung");
  });
});

describe("Randfälle", () => {
  it("verträgt eine leere Datei", () => {
    const vm = buildChapterViewModel(buch(1), 1, "");
    expect(vm.verses).toEqual([]);
    expect(vm.title).toBe("1. Mose 1");
  });

  it("verträgt eine Datei ganz ohne Verse", () => {
    const vm = buildChapterViewModel(buch(1), 1, "# Überschrift\n\nNur Fliesstext.\n");
    expect(vm.verses).toEqual([]);
  });
});
