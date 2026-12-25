import { describe, it, expect } from "vitest";
import {
  buildChapterViewModel,
  withoutItalics,
  TESTAMENT_LABELS,
  CATEGORY_LABELS,
} from "../../src/core/chapterViewModel";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";

const book = (nr: number) => BIBLE_BOOKS[nr - 1];

const CHAPTER = `# 1. Mose 49

[[1. Mose 48|← 1. Mose 48]] | [[1. Mose]] | [[1. Mose 50|1. Mose 50 →]]
***


###### 13
Sẹbulon wird am Meeresufer wohnen.

###### 14
Ịssachar ist ein Beispielvers mit Unterpunkt im Text.

###### 15
Er wird seine Schulter beugen und hart arbeiten.
`;

describe("buildChapterViewModel", () => {
  const vm = buildChapterViewModel(book(1), 49, CHAPTER);

  it("sets title and classification", () => {
    expect(vm.title).toBe("1. Mose 49");
    expect(vm.testamentLabel).toBe("Hebräisch-Aramäische Schriften");
    expect(vm.categoryLabel).toBe("Pentateuch");
  });

  it("carries book and chapter over", () => {
    expect(vm.book.number).toBe(1);
    expect(vm.chapter).toBe(49);
  });

  it("returns the verses in reading order", () => {
    expect(vm.verses.map((v) => v.number)).toEqual([13, 14, 15]);
  });

  it("does not take heading and navigation line as verses", () => {
    const everything = vm.verses.map((v) => v.plainText).join(" ");
    expect(everything).not.toContain("[[1. Mose 48");
    expect(everything).not.toContain("***");
  });
});

describe("verse text in the view model", () => {
  const vm = buildChapterViewModel(book(1), 49, CHAPTER);

  it("is the verse exactly as it stands in the file", () => {
    expect(vm.verses.find((v) => v.number === 14)!.plainText).toBe(
      "Ịssachar ist ein Beispielvers mit Unterpunkt im Text.",
    );
  });
});

describe("Beschriftungen", () => {
  it("kennt beide Schriftenteile", () => {
    expect(TESTAMENT_LABELS.OT).toBe("Hebräisch-Aramäische Schriften");
    expect(TESTAMENT_LABELS.NT).toBe("Christliche Griechische Schriften");
  });

  it("labels every category occurring in the data", () => {
    const benutzte = new Set(BIBLE_BOOKS.map((b) => b.category));
    for (const kategorie of benutzte) {
      expect(CATEGORY_LABELS[kategorie], kategorie).toBeTruthy();
    }
  });

  it("classifies books of both Scriptures correctly", () => {
    expect(buildChapterViewModel(book(40), 24, "").testamentLabel).toBe(
      "Christliche Griechische Schriften",
    );
    expect(buildChapterViewModel(book(40), 24, "").categoryLabel).toBe("Evangelien");
    expect(buildChapterViewModel(book(66), 22, "").categoryLabel).toBe("Offenbarung");
  });
});

describe("edge cases", () => {
  it("copes with an empty file", () => {
    const vm = buildChapterViewModel(book(1), 1, "");
    expect(vm.verses).toEqual([]);
    expect(vm.title).toBe("1. Mose 1");
  });

  it("copes with a file that has no verses at all", () => {
    const vm = buildChapterViewModel(book(1), 1, "# Überschrift\n\nNur Fliesstext.\n");
    expect(vm.verses).toEqual([]);
  });
});

describe("withoutItalics", () => {
  it("strips one enclosing pair of asterisks", () => {
    expect(withoutItalics("*Ein Musikstück von David.*")).toBe("Ein Musikstück von David.");
  });

  it("leaves text without asterisks unchanged", () => {
    expect(withoutItalics("Ein Lied der Aufstiege.")).toBe("Ein Lied der Aufstiege.");
  });

  it("leaves **bold** alone — two asterisks mean something else", () => {
    expect(withoutItalics("**Fett**")).toBe("**Fett**");
  });

  it("does not fire on asterisks at one end only", () => {
    expect(withoutItalics("*Nur vorn")).toBe("*Nur vorn");
    expect(withoutItalics("Nur hinten*")).toBe("Nur hinten*");
  });

  it("leaves inner asterisks standing", () => {
    expect(withoutItalics("*Ein *besonderes* Musikstück.*")).toBe("Ein *besonderes* Musikstück.");
  });

  it("trims whitespace at the edges", () => {
    expect(withoutItalics("  *Ein Gebet.*  ")).toBe("Ein Gebet.");
  });
});

describe("the Psalm's superscription in the view model", () => {
  const PSALM_23 = [
    "# Psalm 23",
    "",
    "***",
    "",
    "###### -",
    "*Ein Musikstück von David.*",
    "",
    "###### 1",
    "Erster Beispielvers im Psalm.",
    "",
  ].join("\n");

  it("delivers the superscription without asterisks", () => {
    const model = buildChapterViewModel(book(19), 23, PSALM_23);
    expect(model.superscription).toBe("Ein Musikstück von David.");
  });

  it("delivers null where the chapter has none", () => {
    const model = buildChapterViewModel(book(1), 49, CHAPTER);
    expect(model.superscription).toBeNull();
  });

  it("keeps it out of the verses", () => {
    const model = buildChapterViewModel(book(19), 23, PSALM_23);
    expect(model.verses.map((v) => v.number)).toEqual([1]);
    // No verse's plain text contains it.
    expect(model.verses[0].plainText).toBe("Erster Beispielvers im Psalm.");
    for (const verse of model.verses) {
      expect(verse.plainText).not.toContain("Musikstück");
    }
  });

  it("is no verse a selection could hang off", () => {
    // The superscription is deliberately not a VerseVM: it has no number, so a
    // selection inside it finds no verse.
    const model = buildChapterViewModel(book(19), 23, PSALM_23);
    expect(typeof model.superscription).toBe("string");
  });
});

describe("chapterTitle", () => {
  it("names a book of one chapter without a number, as the JW Library does", async () => {
    const { chapterTitle } = await import("../../src/core/chapterViewModel");
    const { BIBLE_BOOKS } = await import("../../src/data/bibleBooks");
    const judas = BIBLE_BOOKS.find((b) => b.name === "Judas")!;
    const psalm = BIBLE_BOOKS.find((b) => b.name === "Psalm")!;
    expect(chapterTitle(judas, 1)).toBe("Judas");
    expect(chapterTitle(psalm, 23)).toBe("Psalm 23");
  });
});
