import { describe, it, expect } from "vitest";
import { parseChapter, extractVerseRange, lastVerseNumber } from "../../src/core/chapterParser";

/** Aufbau wie die echten Dateien in Resources/Bibel/. */
const KAPITEL = `# 1. Mose 49

[[1. Mose 48|← 1. Mose 48]] | [[1. Mose]] | [[1. Mose 50|1. Mose 50 →]]
***


###### 13
Sẹbulon wird am Meeresufer wohnen, am Ufer, wo die Schiffe vor Anker liegen.

###### 14
Ịssachar ist ein Esel mit starken Knochen, der sich zwischen den beiden Satteltaschen hinlegt.

###### 15
Er wird sehen, dass der Ruheort gut und das Land lieblich ist.
`;

describe("parseChapter", () => {
  it("findet alle Verse", () => {
    const chapter = parseChapter(KAPITEL);
    expect(chapter.verses.map((v) => v.number)).toEqual([13, 14, 15]);
  });

  it("liest den Verstext ohne umgebende Leerzeilen", () => {
    const chapter = parseChapter(KAPITEL);
    expect(chapter.byNumber.get(14)?.text).toBe(
      "Ịssachar ist ein Esel mit starken Knochen, der sich zwischen den beiden Satteltaschen hinlegt.",
    );
  });

  it("nimmt Überschrift, Navigationszeile und Trenner nicht als Vers", () => {
    const chapter = parseChapter(KAPITEL);
    const alleTexte = chapter.verses.map((v) => v.text).join("\n");
    expect(alleTexte).not.toContain("# 1. Mose 49");
    expect(alleTexte).not.toContain("[[1. Mose 48");
    expect(alleTexte).not.toContain("***");
  });

  it("liefert Positionen, die genau den Verstext abdecken", () => {
    // Grundlage für das Schreiben from Markierungen in Phase 3: Es wird nur
    // dieser Ausschnitt ersetzt, die Datei nicht updated gebaut.
    const chapter = parseChapter(KAPITEL);
    for (const verse of chapter.verses) {
      expect(KAPITEL.slice(verse.textStart, verse.textEnd)).toBe(verse.text);
    }
  });

  it("erlaubt das Ersetzen eines Verses ohne Kollateralschaden", () => {
    const chapter = parseChapter(KAPITEL);
    const verse = chapter.byNumber.get(14)!;
    const updated = KAPITEL.slice(0, verse.textStart) + "ERSETZT" + KAPITEL.slice(verse.textEnd);

    expect(updated).toContain("###### 14\nERSETZT");
    expect(updated).toContain("Sẹbulon wird am Meeresufer");
    expect(updated).toContain("Er wird sehen, dass der Ruheort");
    expect(parseChapter(updated).byNumber.get(14)?.text).toBe("ERSETZT");
  });

  it("liest mehrzeilige Verse vollständig", () => {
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

  it("behält Markierungen im Rohtext", () => {
    const chapter = parseChapter("###### 14\nA ==🔴 markiert== B\n");
    expect(chapter.byNumber.get(14)?.text).toBe("A ==🔴 markiert== B");
  });

  it("kommt mit Lücken in der Nummerierung zurecht", () => {
    const chapter = parseChapter("###### 1\nEins\n\n###### 5\nFünf\n");
    expect(chapter.verses.map((v) => v.number)).toEqual([1, 5]);
    expect(lastVerseNumber(chapter)).toBe(5);
  });

  it("gibt bei leerer Datei nichts zurück", () => {
    expect(parseChapter("").verses).toEqual([]);
    expect(parseChapter("   \n\n").verses).toEqual([]);
    expect(lastVerseNumber(parseChapter(""))).toBe(0);
  });

  it("ignoriert Überschriften anderer Ebenen", () => {
    const chapter = parseChapter("##### 1\nFalsche Ebene\n\n###### 2\nRichtig\n");
    expect(chapter.verses.map((v) => v.number)).toEqual([2]);
  });

  it("ignoriert Überschriften mit Text statt Zahl", () => {
    const chapter = parseChapter("###### Anmerkung\nKein Vers\n\n###### 3\nVers\n");
    expect(chapter.verses.map((v) => v.number)).toEqual([3]);
  });

  it("nimmt bei doppelter Versnummer die erste", () => {
    const chapter = parseChapter("###### 1\nErste\n\n###### 1\nZweite\n");
    expect(chapter.verses).toHaveLength(1);
    expect(chapter.byNumber.get(1)?.text).toBe("Erste");
  });

  it("liest den letzten Vers bis zum Dateiende", () => {
    const chapter = parseChapter("###### 7\nLetzter Vers ohne Zeilenumbruch danach");
    expect(chapter.byNumber.get(7)?.text).toBe("Letzter Vers ohne Zeilenumbruch danach");
  });
});

describe("extractVerseRange", () => {
  const chapter = parseChapter(KAPITEL);

  it("holt einen Einzelvers", () => {
    expect(extractVerseRange(chapter, 14, 14).map((v) => v.number)).toEqual([14]);
  });

  it("holt einen zusammenhängenden Bereich", () => {
    expect(extractVerseRange(chapter, 13, 15).map((v) => v.number)).toEqual([13, 14, 15]);
  });

  it("dreht verdrehte Grenzen um", () => {
    expect(extractVerseRange(chapter, 15, 13).map((v) => v.number)).toEqual([13, 14, 15]);
  });

  it("kappt am Kapitelende statt zu scheitern", () => {
    expect(extractVerseRange(chapter, 14, 99).map((v) => v.number)).toEqual([14, 15]);
  });

  it("gibt für nicht vorhandene Verse nichts zurück", () => {
    expect(extractVerseRange(chapter, 90, 95)).toEqual([]);
  });

  it("überspringt Lücken, statt abzubrechen", () => {
    const mitLuecke = parseChapter("###### 1\nEins\n\n###### 3\nDrei\n");
    expect(extractVerseRange(mitLuecke, 1, 3).map((v) => v.number)).toEqual([1, 3]);
  });
});
