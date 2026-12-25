import { describe, it, expect } from "vitest";
import { parseChapter, extractVerseRange } from "../../src/core/chapterParser";

/** Aufbau wie die echten Dateien in _System/Bibel/. */
const CHAPTER = `# 1. Mose 49

[[1. Mose 48|← 1. Mose 48]] | [[1. Mose]] | [[1. Mose 50|1. Mose 50 →]]
***


###### 13
Sẹbulon wird am Meeresufer wohnen, am Ufer, wo die Schiffe vor Anker liegen.

###### 14
Ịssachar ist ein Beispielvers mit Unterpunkt, der hier zur Prüfung steht.

###### 15
Er wird sehen, dass der Ruheort gut und das Land lieblich ist.
`;

describe("parseChapter", () => {
  it("finds every verse", () => {
    const chapter = parseChapter(CHAPTER);
    expect(chapter.verses.map((v) => v.number)).toEqual([13, 14, 15]);
  });

  it("reads the verse text without surrounding blank lines", () => {
    const chapter = parseChapter(CHAPTER);
    expect(chapter.byNumber.get(14)?.text).toBe(
      "Ịssachar ist ein Beispielvers mit Unterpunkt, der hier zur Prüfung steht.",
    );
  });

  it("does not take heading, navigation line or separator as a verse", () => {
    const chapter = parseChapter(CHAPTER);
    const allTexts = chapter.verses.map((v) => v.text).join("\n");
    expect(allTexts).not.toContain("# 1. Mose 49");
    expect(allTexts).not.toContain("[[1. Mose 48");
    expect(allTexts).not.toContain("***");
  });

  it("reads multi-line verses in full", () => {
    const mehrzeilig = `###### 1
Erste Zeile
zweite Zeile

###### 2
Danach.
`;
    const chapter = parseChapter(mehrzeilig);
    expect(chapter.byNumber.get(1)?.text).toBe("Erste Zeile\nzweite Zeile");
    expect(chapter.byNumber.get(2)?.text).toBe("Danach.");
  });

  it("copes with gaps in the numbering", () => {
    const chapter = parseChapter("###### 1\nEins\n\n###### 5\nFünf\n");
    expect(chapter.verses.map((v) => v.number)).toEqual([1, 5]);
  });

  it("returns nothing for an empty file", () => {
    expect(parseChapter("").verses).toEqual([]);
    expect(parseChapter("   \n\n").verses).toEqual([]);
  });

  it("ignores headings at other levels", () => {
    const chapter = parseChapter("##### 1\nFalsche Ebene\n\n###### 2\nRichtig\n");
    expect(chapter.verses.map((v) => v.number)).toEqual([2]);
  });

  it("ignores headings with text instead of a number", () => {
    const chapter = parseChapter("###### Anmerkung\nKein Vers\n\n###### 3\nVers\n");
    expect(chapter.verses.map((v) => v.number)).toEqual([3]);
  });

  it("takes the first when a verse number appears twice", () => {
    const chapter = parseChapter("###### 1\nErste\n\n###### 1\nZweite\n");
    expect(chapter.verses).toHaveLength(1);
    expect(chapter.byNumber.get(1)?.text).toBe("Erste");
  });

  it("reads the last verse to the end of the file", () => {
    const chapter = parseChapter("###### 7\nLetzter Vers ohne Zeilenumbruch danach");
    expect(chapter.byNumber.get(7)?.text).toBe("Letzter Vers ohne Zeilenumbruch danach");
  });
});

describe("extractVerseRange", () => {
  const chapter = parseChapter(CHAPTER);

  it("fetches a single verse", () => {
    expect(extractVerseRange(chapter, 14, 14).map((v) => v.number)).toEqual([14]);
  });

  it("fetches a contiguous range", () => {
    expect(extractVerseRange(chapter, 13, 15).map((v) => v.number)).toEqual([13, 14, 15]);
  });

  it("dreht verdrehte Grenzen um", () => {
    expect(extractVerseRange(chapter, 15, 13).map((v) => v.number)).toEqual([13, 14, 15]);
  });

  it("clips at the end of the chapter instead of failing", () => {
    expect(extractVerseRange(chapter, 14, 99).map((v) => v.number)).toEqual([14, 15]);
  });

  it("returns nothing for verses that do not exist", () => {
    expect(extractVerseRange(chapter, 90, 95)).toEqual([]);
  });

  it("skips gaps instead of aborting", () => {
    const withGap = parseChapter("###### 1\nEins\n\n###### 3\nDrei\n");
    expect(extractVerseRange(withGap, 1, 3).map((v) => v.number)).toEqual([1, 3]);
  });
});

/**
 * The Psalm's superscription.
 *
 * 124 chapters carry a line `###### -` above verse 1 holding the Psalm's
 * superscription. It used to fall away: the verse pattern recognised only
 * `###### <number>`, which made it invisible in the reader.
 *
 * It is explicitly *not* a verse. Everything the plugin does with verses —
 * notes, the badge, media — hangs off a verse number, and none
 * of it belongs on a superscription.
 */
describe("parseChapter — the Psalm's superscription", () => {
  const PSALM_23 = [
    "# Psalm 23",
    "",
    "[[Psalm 22|← Psalm 22]] | [[Psalm]] | [[Psalm 24|Psalm 24 →]]",
    "***",
    "",
    "",
    "###### -",
    "*Ein Musikstück von David.*",
    "",
    "###### 1",
    "Erster Beispielvers im Psalm dreiundzwanzig.",
    "",
    "###### 2",
    "Auf saftigen Weiden lässt er mich lagern.",
    "",
  ].join("\n");

  it("reads the superscription", () => {
    const chapter = parseChapter(PSALM_23);
    expect(chapter.superscription?.text).toBe("*Ein Musikstück von David.*");
  });

  it("does not count it as a verse", () => {
    const chapter = parseChapter(PSALM_23);
    expect(chapter.verses.map((v) => v.number)).toEqual([1, 2]);
    expect(chapter.byNumber.has(0)).toBe(false);
    expect(Number.isNaN(chapter.verses[0].number)).toBe(false);
  });

  it("leaves verse 1 untouched by it", () => {
    const chapter = parseChapter(PSALM_23);
    const one = chapter.byNumber.get(1)!;
    expect(one.text).toBe("Erster Beispielvers im Psalm dreiundzwanzig.");
  });

  it("returns null where there is none", () => {
    const without = "# 1. Mose 49\n\n***\n\n###### 14\nVers vierzehn.\n";
    expect(parseChapter(without).superscription).toBeNull();
  });

  it("takes the first when two are present", () => {
    const two = "###### -\nFirst.\n\n###### -\nSecond.\n\n###### 1\nVerse one.\n";
    expect(parseChapter(two).superscription?.text).toBe("First.");
    expect(parseChapter(two).verses).toHaveLength(1);
  });

  it("skips an empty superscription line", () => {
    const empty = "###### -\n\n###### 1\nVerse one.\n";
    expect(parseChapter(empty).superscription).toBeNull();
    expect(parseChapter(empty).verses.map((v) => v.number)).toEqual([1]);
  });

  it("copes with a superscription at the end of the file with no verse after it", () => {
    const onlySuper = "# Psalm 1\n\n###### -\n*Alone.*\n";
    const chapter = parseChapter(onlySuper);
    expect(chapter.superscription?.text).toBe("*Alone.*");
    expect(chapter.verses).toHaveLength(0);
  });
});
