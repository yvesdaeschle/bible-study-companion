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
    const kapitel = parseChapter(KAPITEL);
    expect(kapitel.verses.map((v) => v.number)).toEqual([13, 14, 15]);
  });

  it("liest den Verstext ohne umgebende Leerzeilen", () => {
    const kapitel = parseChapter(KAPITEL);
    expect(kapitel.byNumber.get(14)?.text).toBe(
      "Ịssachar ist ein Esel mit starken Knochen, der sich zwischen den beiden Satteltaschen hinlegt.",
    );
  });

  it("nimmt Überschrift, Navigationszeile und Trenner nicht als Vers", () => {
    const kapitel = parseChapter(KAPITEL);
    const alleTexte = kapitel.verses.map((v) => v.text).join("\n");
    expect(alleTexte).not.toContain("# 1. Mose 49");
    expect(alleTexte).not.toContain("[[1. Mose 48");
    expect(alleTexte).not.toContain("***");
  });

  it("liefert Positionen, die genau den Verstext abdecken", () => {
    // Grundlage für das Schreiben from Markierungen in Phase 3: Es wird nur
    // dieser Ausschnitt ersetzt, die Datei nicht updated gebaut.
    const kapitel = parseChapter(KAPITEL);
    for (const vers of kapitel.verses) {
      expect(KAPITEL.slice(vers.textStart, vers.textEnd)).toBe(vers.text);
    }
  });

  it("erlaubt das Ersetzen eines Verses ohne Kollateralschaden", () => {
    const kapitel = parseChapter(KAPITEL);
    const vers = kapitel.byNumber.get(14)!;
    const updated = KAPITEL.slice(0, vers.textStart) + "ERSETZT" + KAPITEL.slice(vers.textEnd);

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
    const kapitel = parseChapter(mehrzeilig);
    expect(kapitel.byNumber.get(1)?.text).toBe("Erste Zeile\nzweite Zeile");
    expect(kapitel.byNumber.get(2)?.text).toBe("Danach.");
  });

  it("behält Markierungen im Rohtext", () => {
    const kapitel = parseChapter("###### 14\nA ==🔴 markiert== B\n");
    expect(kapitel.byNumber.get(14)?.text).toBe("A ==🔴 markiert== B");
  });

  it("kommt mit Lücken in der Nummerierung zurecht", () => {
    const kapitel = parseChapter("###### 1\nEins\n\n###### 5\nFünf\n");
    expect(kapitel.verses.map((v) => v.number)).toEqual([1, 5]);
    expect(lastVerseNumber(kapitel)).toBe(5);
  });

  it("gibt bei leerer Datei nichts zurück", () => {
    expect(parseChapter("").verses).toEqual([]);
    expect(parseChapter("   \n\n").verses).toEqual([]);
    expect(lastVerseNumber(parseChapter(""))).toBe(0);
  });

  it("ignoriert Überschriften anderer Ebenen", () => {
    const kapitel = parseChapter("##### 1\nFalsche Ebene\n\n###### 2\nRichtig\n");
    expect(kapitel.verses.map((v) => v.number)).toEqual([2]);
  });

  it("ignoriert Überschriften mit Text statt Zahl", () => {
    const kapitel = parseChapter("###### Anmerkung\nKein Vers\n\n###### 3\nVers\n");
    expect(kapitel.verses.map((v) => v.number)).toEqual([3]);
  });

  it("nimmt bei doppelter Versnummer die erste", () => {
    const kapitel = parseChapter("###### 1\nErste\n\n###### 1\nZweite\n");
    expect(kapitel.verses).toHaveLength(1);
    expect(kapitel.byNumber.get(1)?.text).toBe("Erste");
  });

  it("liest den letzten Vers bis zum Dateiende", () => {
    const kapitel = parseChapter("###### 7\nLetzter Vers ohne Zeilenumbruch danach");
    expect(kapitel.byNumber.get(7)?.text).toBe("Letzter Vers ohne Zeilenumbruch danach");
  });
});

describe("extractVerseRange", () => {
  const kapitel = parseChapter(KAPITEL);

  it("holt einen Einzelvers", () => {
    expect(extractVerseRange(kapitel, 14, 14).map((v) => v.number)).toEqual([14]);
  });

  it("holt einen zusammenhängenden Bereich", () => {
    expect(extractVerseRange(kapitel, 13, 15).map((v) => v.number)).toEqual([13, 14, 15]);
  });

  it("dreht verdrehte Grenzen um", () => {
    expect(extractVerseRange(kapitel, 15, 13).map((v) => v.number)).toEqual([13, 14, 15]);
  });

  it("kappt am Kapitelende statt zu scheitern", () => {
    expect(extractVerseRange(kapitel, 14, 99).map((v) => v.number)).toEqual([14, 15]);
  });

  it("gibt für nicht vorhandene Verse nichts zurück", () => {
    expect(extractVerseRange(kapitel, 90, 95)).toEqual([]);
  });

  it("überspringt Lücken, statt abzubrechen", () => {
    const mitLuecke = parseChapter("###### 1\nEins\n\n###### 3\nDrei\n");
    expect(extractVerseRange(mitLuecke, 1, 3).map((v) => v.number)).toEqual([1, 3]);
  });
});
