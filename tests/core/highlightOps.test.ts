import { describe, it, expect } from "vitest";
import {
  applyHighlight,
  highlightWholeVerse,
  recolorHighlight,
  removeHighlight,
  removeAllHighlights,
  highlightText,
  countHighlights,
  replaceVerseText,
  applyToVerse,
  type OpResult,
} from "../../src/core/highlightOps";
import { plain } from "../../src/core/highlightCodec";
import { HIGHLIGHT_COLORS } from "../../src/core/types";

const VERSE =
  "Ịssachar ist ein Esel mit starken Knochen, der sich zwischen den beiden Satteltaschen hinlegt.";

/** Bequemer Zugriff auf das Ergebnis, wenn es gelingen soll. */
function md(ergebnis: OpResult): string {
  if (!ergebnis.ok) throw new Error(`Unerwartet fehlgeschlagen: ${ergebnis.reason}`);
  return ergebnis.markdown;
}

/** Klartext-Position eines Ausschnitts. */
function area(text: string, excerpt: string): [number, number] {
  const start = text.indexOf(excerpt);
  if (start < 0) throw new Error(`"${excerpt}" nicht gefunden`);
  return [start, start + excerpt.length];
}

describe("applyHighlight", () => {
  it("markiert einen Ausschnitt", () => {
    const [from, to] = area(VERSE, "ein Esel mit starken Knochen");
    expect(md(applyHighlight(VERSE, from, to, "rot"))).toBe(
      "Ịssachar ist ==🔴 ein Esel mit starken Knochen==, der sich zwischen den beiden Satteltaschen hinlegt.",
    );
  });

  it("markiert am Versanfang", () => {
    expect(md(applyHighlight(VERSE, 0, 8, "gelb"))).toBe(
      "==🟡 Ịssachar== ist ein Esel mit starken Knochen, der sich zwischen den beiden Satteltaschen hinlegt.",
    );
  });

  it("markiert am Versende", () => {
    const ergebnis = md(applyHighlight(VERSE, VERSE.length - 8, VERSE.length, "blau"));
    expect(ergebnis.endsWith("==🔵 hinlegt.==")).toBe(true);
  });

  it("markiert den ganzen Vers, wenn die Auswahl alles umfasst", () => {
    expect(md(applyHighlight(VERSE, 0, VERSE.length, "lila"))).toBe(`==🟣 ${VERSE}==`);
  });

  it("schneidet Leerraum an den Rändern ab", () => {
    // Beim Ziehen mit der Maus rutscht regelmässig ein Leerzeichen mit hinein.
    const [from, to] = area(VERSE, "ein Esel");
    const ergebnis = md(applyHighlight(VERSE, from - 1, to + 1, "gruen"));
    expect(ergebnis).toContain("==🟢 ein Esel==");
    expect(ergebnis).not.toContain("==🟢  ein");
    expect(ergebnis).not.toContain("Esel ==");
  });

  it("verändert den Wortlaut nicht", () => {
    const [from, to] = area(VERSE, "starken Knochen");
    expect(plain(md(applyHighlight(VERSE, from, to, "orange")))).toBe(VERSE);
  });

  it("dreht verdrehte Grenzen um", () => {
    const [from, to] = area(VERSE, "ein Esel");
    expect(md(applyHighlight(VERSE, to, from, "rot"))).toBe(md(applyHighlight(VERSE, from, to, "rot")));
  });

  it("beherrscht alle sechs Farben", () => {
    const [from, to] = area(VERSE, "ein Esel");
    for (const color of HIGHLIGHT_COLORS) {
      const ergebnis = md(applyHighlight(VERSE, from, to, color));
      expect(plain(ergebnis)).toBe(VERSE);
      expect(countHighlights(ergebnis)).toBe(1);
    }
  });

  it("setzt eine zweite Markierung neben eine bestehende", () => {
    const erste = md(applyHighlight(VERSE, ...area(VERSE, "ein Esel"), "rot"));
    const [from, to] = area(VERSE, "Satteltaschen");
    const zweite = md(applyHighlight(erste, from, to, "blau"));
    expect(countHighlights(zweite)).toBe(2);
    expect(plain(zweite)).toBe(VERSE);
  });

  it("lehnt eine leere Auswahl ab", () => {
    const ergebnis = applyHighlight(VERSE, 5, 5, "rot");
    expect(ergebnis.ok).toBe(false);
    if (!ergebnis.ok) expect(ergebnis.reason).toMatch(/leer/i);
  });

  it("lehnt reinen Leerraum ab", () => {
    const ergebnis = applyHighlight("A   B", 1, 4, "rot");
    expect(ergebnis.ok).toBe(false);
  });

  it("lehnt eine Auswahl innerhalb einer bestehenden Markierung ab", () => {
    const highlighted = md(applyHighlight(VERSE, ...area(VERSE, "ein Esel mit starken Knochen"), "rot"));
    const ergebnis = applyHighlight(highlighted, ...area(VERSE, "Esel"), "blau");
    expect(ergebnis.ok).toBe(false);
    if (!ergebnis.ok) expect(ergebnis.reason).toMatch(/bereits markiert/i);
  });

  it("lehnt eine Auswahl ab, die über eine Markierung hinausreicht", () => {
    // Verschachtelte == wären im Markdown nicht mehr eindeutig lesbar.
    const highlighted = md(applyHighlight(VERSE, ...area(VERSE, "ein Esel"), "rot"));
    const ergebnis = applyHighlight(highlighted, ...area(VERSE, "ist ein Esel mit"), "blau");
    expect(ergebnis.ok).toBe(false);
    if (!ergebnis.ok) expect(ergebnis.reason).toMatch(/hinaus/i);
  });

  it("lehnt Positionen ausserhalb des Verses ab", () => {
    expect(applyHighlight(VERSE, 5000, 5010, "rot").ok).toBe(false);
  });
});

describe("highlightWholeVerse", () => {
  it("markiert den ganzen Vers", () => {
    expect(md(highlightWholeVerse(VERSE, "gelb"))).toBe(`==🟡 ${VERSE}==`);
  });

  it("ersetzt bestehende Markierungen, statt zu verschachteln", () => {
    const before = md(applyHighlight(VERSE, ...area(VERSE, "ein Esel"), "rot"));
    const after = md(highlightWholeVerse(before, "blau"));
    expect(countHighlights(after)).toBe(1);
    expect(plain(after)).toBe(VERSE);
    expect(after).not.toContain("🔴");
  });

  it("lehnt einen leeren Vers ab", () => {
    expect(highlightWholeVerse("   ", "rot").ok).toBe(false);
  });
});

describe("recolorHighlight", () => {
  const einfach = md(applyHighlight(VERSE, ...area(VERSE, "ein Esel"), "rot"));

  it("wechselt die Farbe", () => {
    expect(md(recolorHighlight(einfach, 0, "blau"))).toContain("==🔵 ein Esel==");
  });

  it("lässt den Wortlaut unangetastet", () => {
    expect(plain(md(recolorHighlight(einfach, 0, "gruen")))).toBe(VERSE);
  });

  it("trifft bei mehreren Markierungen die richtige", () => {
    const zwei = md(applyHighlight(einfach, ...area(VERSE, "Satteltaschen"), "gelb"));
    const changedPaths = md(recolorHighlight(zwei, 1, "lila"));
    expect(changedPaths).toContain("==🔴 ein Esel==");
    expect(changedPaths).toContain("==🟣 Satteltaschen==");
  });

  it("gibt einer Markierung ohne Emoji nun eine ausdrückliche Farbe", () => {
    // Von Hand gesetztes ==…== bleibt beim Lesen unverändert, aber wenn der
    // Nutzer ausdrücklich eine Farbe wählt, wird sie auch written.
    const byHand = "A ==von Hand== B";
    expect(md(recolorHighlight(byHand, 0, "orange"))).toBe("A ==🟠 von Hand== B");
  });

  it("lehnt einen unbekannten Index ab", () => {
    expect(recolorHighlight(einfach, 7, "rot").ok).toBe(false);
    expect(recolorHighlight(VERSE, 0, "rot").ok).toBe(false);
  });
});

describe("removeHighlight", () => {
  it("stellt den Vers zeichengenau wieder her", () => {
    const highlighted = md(applyHighlight(VERSE, ...area(VERSE, "ein Esel"), "rot"));
    expect(md(removeHighlight(highlighted, 0))).toBe(VERSE);
  });

  it("entfernt nur die gewählte Markierung", () => {
    const eins = md(applyHighlight(VERSE, ...area(VERSE, "ein Esel"), "rot"));
    const zwei = md(applyHighlight(eins, ...area(VERSE, "Satteltaschen"), "blau"));
    const remaining = md(removeHighlight(zwei, 0));
    expect(remaining).not.toContain("🔴");
    expect(remaining).toContain("==🔵 Satteltaschen==");
    expect(plain(remaining)).toBe(VERSE);
  });

  it("entfernt auch eine Markierung ohne Emoji", () => {
    expect(md(removeHighlight("A ==von Hand== B", 0))).toBe("A von Hand B");
  });

  it("lehnt einen unbekannten Index ab", () => {
    expect(removeHighlight(VERSE, 0).ok).toBe(false);
  });

  it("räumt mit removeAllHighlights alles ab", () => {
    const zwei = md(
      applyHighlight(
        md(applyHighlight(VERSE, ...area(VERSE, "ein Esel"), "rot")),
        ...area(VERSE, "Satteltaschen"),
        "blau",
      ),
    );
    expect(md(removeAllHighlights(zwei))).toBe(VERSE);
  });
});

describe("Setzen und Entfernen heben sich auf", () => {
  it("stellt jeden Ausschnitt des Verses wieder her", () => {
    // Über viele Ausschnitte hinweg: markieren, entfernen, Original zurück.
    const error: string[] = [];
    for (let from = 0; from < VERSE.length - 4; from += 3) {
      const to = Math.min(from + 12, VERSE.length);
      const applied = applyHighlight(VERSE, from, to, "rot");
      if (!applied.ok) continue; // Auswahl war nur Leerraum
      const back = removeHighlight(applied.markdown, 0);
      if (!back.ok || back.markdown !== VERSE) {
        error.push(`${from}–${to}: ${back.ok ? back.markdown : back.reason}`);
      }
    }
    expect(error).toEqual([]);
  });

  it("erhält Sonderzeichen der Neuen-Welt-Übersetzung", () => {
    const withChars = "Sẹbulon wird am Meeresufer wohnen, wo die Schiffe vor Anker liegen.";
    const [from, to] = area(withChars, "Sẹbulon");
    const applied = md(applyHighlight(withChars, from, to, "gruen"));
    expect(applied).toContain("==🟢 Sẹbulon==");
    expect(md(removeHighlight(applied, 0))).toBe(withChars);
  });

  it("überlebt einen Farbwechsel unbeschadet", () => {
    let current = md(applyHighlight(VERSE, ...area(VERSE, "ein Esel"), "rot"));
    for (const color of HIGHLIGHT_COLORS) {
      current = md(recolorHighlight(current, 0, color));
      expect(plain(current)).toBe(VERSE);
    }
    expect(md(removeHighlight(current, 0))).toBe(VERSE);
  });
});

describe("highlightText und countHighlights", () => {
  it("liefert den Wortlaut einer Markierung", () => {
    const highlighted = md(applyHighlight(VERSE, ...area(VERSE, "ein Esel"), "rot"));
    expect(highlightText(highlighted, 0)).toBe("ein Esel");
    expect(highlightText(highlighted, 1)).toBeNull();
  });

  it("zählt richtig", () => {
    expect(countHighlights(VERSE)).toBe(0);
    expect(countHighlights("a ==🔴 b== c ==🟢 d==")).toBe(2);
    expect(countHighlights("a ==ohne Emoji== b")).toBe(1);
  });
});

describe("replaceVerseText", () => {
  const CHAPTER = `# 1. Mose 49

[[1. Mose 48]] | [[1. Mose]] | [[1. Mose 50]]
***


###### 14
${VERSE}

###### 15
Er wird sehen, dass der Ruheort gut ist.
`;
  const start = CHAPTER.indexOf(VERSE);
  const end = start + VERSE.length;

  it("tauscht genau den Verstext", () => {
    const updated = replaceVerseText(CHAPTER, start, end, "ERSETZT");
    expect(updated).toContain("###### 14\nERSETZT");
  });

  it("lässt alles andere Zeichen für Zeichen unangetastet", () => {
    const updated = replaceVerseText(CHAPTER, start, end, "ERSETZT");
    expect(updated.slice(0, start)).toBe(CHAPTER.slice(0, start));
    expect(updated.slice(start + "ERSETZT".length)).toBe(CHAPTER.slice(end));
  });

  it("erhält Überschrift, Navigationszeile und Nachbarvers", () => {
    const updated = replaceVerseText(CHAPTER, start, end, "ERSETZT");
    expect(updated).toContain("# 1. Mose 49");
    expect(updated).toContain("[[1. Mose 48]] | [[1. Mose]] | [[1. Mose 50]]");
    expect(updated).toContain("***");
    expect(updated).toContain("Er wird sehen, dass der Ruheort gut ist.");
  });

  it("ändert nur die Länge um die Differenz", () => {
    const inserted = md(applyHighlight(VERSE, ...area(VERSE, "ein Esel"), "rot"));
    const updated = replaceVerseText(CHAPTER, start, end, inserted);
    expect(updated.length - CHAPTER.length).toBe(inserted.length - VERSE.length);
  });

  it("wehrt unmögliche Bereiche ab", () => {
    expect(() => replaceVerseText(CHAPTER, -1, 5, "x")).toThrow(RangeError);
    expect(() => replaceVerseText(CHAPTER, 5, 999999, "x")).toThrow(RangeError);
    expect(() => replaceVerseText(CHAPTER, 50, 10, "x")).toThrow(RangeError);
  });
});

describe("applyToVerse", () => {
  const DRAWN = "Ịssachar ist ein Esel mit starken Knochen.";

  it("lässt die Änderung durch, solange der Vers derselbe ist", () => {
    const ergebnis = applyToVerse(DRAWN, DRAWN, (t) =>
      applyHighlight(t, ...area(t, "ein Esel"), "rot"),
    );
    expect(ergebnis.ok).toBe(true);
    expect(md(ergebnis)).toContain("==\u{1F534} ein Esel==");
  });

  it("lehnt ab, sobald in der Datei ein anderer Wortlaut steht", () => {
    const inzwischen = "Dann sagte Jakob: Ịssachar ist ein Esel mit starken Knochen.";
    // Dieselben Zahlen wie top — sie zeigen jetzt auf „Iss“ statt auf „ein Esel“.
    const ergebnis = applyToVerse(DRAWN, inzwischen, (t) => applyHighlight(t, 17, 25, "rot"));
    expect(ergebnis.ok).toBe(false);
    expect(ergebnis.ok === false && ergebnis.reason).toContain("geändert");
  });

  it("merkt auch den Unterschied, den nur die Auszeichnung ausmacht", () => {
    // Klartext identisch, Markierungsnummern verschoben — genau der Fall,
    // der `recolorHighlight` und `removeHighlight` danebengreifen liess.
    const withHighlight = "==\u{1F534} Ịssachar== ist ein Esel mit starken Knochen.";
    const ergebnis = applyToVerse(DRAWN, withHighlight, (t) => removeHighlight(t, 0));
    expect(ergebnis.ok).toBe(false);
  });

  it("reicht die Ablehnung der Operation selbst unverändert weiter", () => {
    const ergebnis = applyToVerse(DRAWN, DRAWN, () => ({ ok: false, reason: "eigener Grund" }));
    expect(ergebnis.ok === false && ergebnis.reason).toBe("eigener Grund");
  });
});
