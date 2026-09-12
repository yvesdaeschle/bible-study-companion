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

const VERS =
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
    const [from, to] = area(VERS, "ein Esel mit starken Knochen");
    expect(md(applyHighlight(VERS, from, to, "rot"))).toBe(
      "Ịssachar ist ==🔴 ein Esel mit starken Knochen==, der sich zwischen den beiden Satteltaschen hinlegt.",
    );
  });

  it("markiert am Versanfang", () => {
    expect(md(applyHighlight(VERS, 0, 8, "gelb"))).toBe(
      "==🟡 Ịssachar== ist ein Esel mit starken Knochen, der sich zwischen den beiden Satteltaschen hinlegt.",
    );
  });

  it("markiert am Versende", () => {
    const ergebnis = md(applyHighlight(VERS, VERS.length - 8, VERS.length, "blau"));
    expect(ergebnis.endsWith("==🔵 hinlegt.==")).toBe(true);
  });

  it("markiert den ganzen Vers, wenn die Auswahl alles umfasst", () => {
    expect(md(applyHighlight(VERS, 0, VERS.length, "lila"))).toBe(`==🟣 ${VERS}==`);
  });

  it("schneidet Leerraum an den Rändern ab", () => {
    // Beim Ziehen mit der Maus rutscht regelmässig ein Leerzeichen mit hinein.
    const [from, to] = area(VERS, "ein Esel");
    const ergebnis = md(applyHighlight(VERS, from - 1, to + 1, "gruen"));
    expect(ergebnis).toContain("==🟢 ein Esel==");
    expect(ergebnis).not.toContain("==🟢  ein");
    expect(ergebnis).not.toContain("Esel ==");
  });

  it("verändert den Wortlaut nicht", () => {
    const [from, to] = area(VERS, "starken Knochen");
    expect(plain(md(applyHighlight(VERS, from, to, "orange")))).toBe(VERS);
  });

  it("dreht verdrehte Grenzen um", () => {
    const [from, to] = area(VERS, "ein Esel");
    expect(md(applyHighlight(VERS, to, from, "rot"))).toBe(md(applyHighlight(VERS, from, to, "rot")));
  });

  it("beherrscht alle sechs Farben", () => {
    const [from, to] = area(VERS, "ein Esel");
    for (const color of HIGHLIGHT_COLORS) {
      const ergebnis = md(applyHighlight(VERS, from, to, color));
      expect(plain(ergebnis)).toBe(VERS);
      expect(countHighlights(ergebnis)).toBe(1);
    }
  });

  it("setzt eine zweite Markierung neben eine bestehende", () => {
    const erste = md(applyHighlight(VERS, ...area(VERS, "ein Esel"), "rot"));
    const [from, to] = area(VERS, "Satteltaschen");
    const zweite = md(applyHighlight(erste, from, to, "blau"));
    expect(countHighlights(zweite)).toBe(2);
    expect(plain(zweite)).toBe(VERS);
  });

  it("lehnt eine leere Auswahl ab", () => {
    const ergebnis = applyHighlight(VERS, 5, 5, "rot");
    expect(ergebnis.ok).toBe(false);
    if (!ergebnis.ok) expect(ergebnis.reason).toMatch(/leer/i);
  });

  it("lehnt reinen Leerraum ab", () => {
    const ergebnis = applyHighlight("A   B", 1, 4, "rot");
    expect(ergebnis.ok).toBe(false);
  });

  it("lehnt eine Auswahl innerhalb einer bestehenden Markierung ab", () => {
    const highlighted = md(applyHighlight(VERS, ...area(VERS, "ein Esel mit starken Knochen"), "rot"));
    const ergebnis = applyHighlight(highlighted, ...area(VERS, "Esel"), "blau");
    expect(ergebnis.ok).toBe(false);
    if (!ergebnis.ok) expect(ergebnis.reason).toMatch(/bereits markiert/i);
  });

  it("lehnt eine Auswahl ab, die über eine Markierung hinausreicht", () => {
    // Verschachtelte == wären im Markdown nicht mehr eindeutig lesbar.
    const highlighted = md(applyHighlight(VERS, ...area(VERS, "ein Esel"), "rot"));
    const ergebnis = applyHighlight(highlighted, ...area(VERS, "ist ein Esel mit"), "blau");
    expect(ergebnis.ok).toBe(false);
    if (!ergebnis.ok) expect(ergebnis.reason).toMatch(/hinaus/i);
  });

  it("lehnt Positionen ausserhalb des Verses ab", () => {
    expect(applyHighlight(VERS, 5000, 5010, "rot").ok).toBe(false);
  });
});

describe("highlightWholeVerse", () => {
  it("markiert den ganzen Vers", () => {
    expect(md(highlightWholeVerse(VERS, "gelb"))).toBe(`==🟡 ${VERS}==`);
  });

  it("ersetzt bestehende Markierungen, statt zu verschachteln", () => {
    const before = md(applyHighlight(VERS, ...area(VERS, "ein Esel"), "rot"));
    const after = md(highlightWholeVerse(before, "blau"));
    expect(countHighlights(after)).toBe(1);
    expect(plain(after)).toBe(VERS);
    expect(after).not.toContain("🔴");
  });

  it("lehnt einen leeren Vers ab", () => {
    expect(highlightWholeVerse("   ", "rot").ok).toBe(false);
  });
});

describe("recolorHighlight", () => {
  const einfach = md(applyHighlight(VERS, ...area(VERS, "ein Esel"), "rot"));

  it("wechselt die Farbe", () => {
    expect(md(recolorHighlight(einfach, 0, "blau"))).toContain("==🔵 ein Esel==");
  });

  it("lässt den Wortlaut unangetastet", () => {
    expect(plain(md(recolorHighlight(einfach, 0, "gruen")))).toBe(VERS);
  });

  it("trifft bei mehreren Markierungen die richtige", () => {
    const zwei = md(applyHighlight(einfach, ...area(VERS, "Satteltaschen"), "gelb"));
    const changedPaths = md(recolorHighlight(zwei, 1, "lila"));
    expect(changedPaths).toContain("==🔴 ein Esel==");
    expect(changedPaths).toContain("==🟣 Satteltaschen==");
  });

  it("gibt einer Markierung ohne Emoji nun eine ausdrückliche Farbe", () => {
    // Von Hand gesetztes ==…== bleibt beim Lesen unverändert, aber wenn der
    // Nutzer ausdrücklich eine Farbe wählt, wird sie auch written.
    const vonHand = "A ==von Hand== B";
    expect(md(recolorHighlight(vonHand, 0, "orange"))).toBe("A ==🟠 von Hand== B");
  });

  it("lehnt einen unbekannten Index ab", () => {
    expect(recolorHighlight(einfach, 7, "rot").ok).toBe(false);
    expect(recolorHighlight(VERS, 0, "rot").ok).toBe(false);
  });
});

describe("removeHighlight", () => {
  it("stellt den Vers zeichengenau wieder her", () => {
    const highlighted = md(applyHighlight(VERS, ...area(VERS, "ein Esel"), "rot"));
    expect(md(removeHighlight(highlighted, 0))).toBe(VERS);
  });

  it("entfernt nur die gewählte Markierung", () => {
    const eins = md(applyHighlight(VERS, ...area(VERS, "ein Esel"), "rot"));
    const zwei = md(applyHighlight(eins, ...area(VERS, "Satteltaschen"), "blau"));
    const uebrig = md(removeHighlight(zwei, 0));
    expect(uebrig).not.toContain("🔴");
    expect(uebrig).toContain("==🔵 Satteltaschen==");
    expect(plain(uebrig)).toBe(VERS);
  });

  it("entfernt auch eine Markierung ohne Emoji", () => {
    expect(md(removeHighlight("A ==von Hand== B", 0))).toBe("A von Hand B");
  });

  it("lehnt einen unbekannten Index ab", () => {
    expect(removeHighlight(VERS, 0).ok).toBe(false);
  });

  it("räumt mit removeAllHighlights alles ab", () => {
    const zwei = md(
      applyHighlight(
        md(applyHighlight(VERS, ...area(VERS, "ein Esel"), "rot")),
        ...area(VERS, "Satteltaschen"),
        "blau",
      ),
    );
    expect(md(removeAllHighlights(zwei))).toBe(VERS);
  });
});

describe("Setzen und Entfernen heben sich auf", () => {
  it("stellt jeden Ausschnitt des Verses wieder her", () => {
    // Über viele Ausschnitte hinweg: markieren, entfernen, Original zurück.
    const error: string[] = [];
    for (let from = 0; from < VERS.length - 4; from += 3) {
      const to = Math.min(from + 12, VERS.length);
      const applied = applyHighlight(VERS, from, to, "rot");
      if (!applied.ok) continue; // Auswahl war nur Leerraum
      const back = removeHighlight(applied.markdown, 0);
      if (!back.ok || back.markdown !== VERS) {
        error.push(`${from}–${to}: ${back.ok ? back.markdown : back.reason}`);
      }
    }
    expect(error).toEqual([]);
  });

  it("erhält Sonderzeichen der Neuen-Welt-Übersetzung", () => {
    const mitZeichen = "Sẹbulon wird am Meeresufer wohnen, wo die Schiffe vor Anker liegen.";
    const [from, to] = area(mitZeichen, "Sẹbulon");
    const applied = md(applyHighlight(mitZeichen, from, to, "gruen"));
    expect(applied).toContain("==🟢 Sẹbulon==");
    expect(md(removeHighlight(applied, 0))).toBe(mitZeichen);
  });

  it("überlebt einen Farbwechsel unbeschadet", () => {
    let current = md(applyHighlight(VERS, ...area(VERS, "ein Esel"), "rot"));
    for (const color of HIGHLIGHT_COLORS) {
      current = md(recolorHighlight(current, 0, color));
      expect(plain(current)).toBe(VERS);
    }
    expect(md(removeHighlight(current, 0))).toBe(VERS);
  });
});

describe("highlightText und countHighlights", () => {
  it("liefert den Wortlaut einer Markierung", () => {
    const highlighted = md(applyHighlight(VERS, ...area(VERS, "ein Esel"), "rot"));
    expect(highlightText(highlighted, 0)).toBe("ein Esel");
    expect(highlightText(highlighted, 1)).toBeNull();
  });

  it("zählt richtig", () => {
    expect(countHighlights(VERS)).toBe(0);
    expect(countHighlights("a ==🔴 b== c ==🟢 d==")).toBe(2);
    expect(countHighlights("a ==ohne Emoji== b")).toBe(1);
  });
});

describe("replaceVerseText", () => {
  const KAPITEL = `# 1. Mose 49

[[1. Mose 48]] | [[1. Mose]] | [[1. Mose 50]]
***


###### 14
${VERS}

###### 15
Er wird sehen, dass der Ruheort gut ist.
`;
  const start = KAPITEL.indexOf(VERS);
  const end = start + VERS.length;

  it("tauscht genau den Verstext", () => {
    const updated = replaceVerseText(KAPITEL, start, end, "ERSETZT");
    expect(updated).toContain("###### 14\nERSETZT");
  });

  it("lässt alles andere Zeichen für Zeichen unangetastet", () => {
    const updated = replaceVerseText(KAPITEL, start, end, "ERSETZT");
    expect(updated.slice(0, start)).toBe(KAPITEL.slice(0, start));
    expect(updated.slice(start + "ERSETZT".length)).toBe(KAPITEL.slice(end));
  });

  it("erhält Überschrift, Navigationszeile und Nachbarvers", () => {
    const updated = replaceVerseText(KAPITEL, start, end, "ERSETZT");
    expect(updated).toContain("# 1. Mose 49");
    expect(updated).toContain("[[1. Mose 48]] | [[1. Mose]] | [[1. Mose 50]]");
    expect(updated).toContain("***");
    expect(updated).toContain("Er wird sehen, dass der Ruheort gut ist.");
  });

  it("ändert nur die Länge um die Differenz", () => {
    const inserted = md(applyHighlight(VERS, ...area(VERS, "ein Esel"), "rot"));
    const updated = replaceVerseText(KAPITEL, start, end, inserted);
    expect(updated.length - KAPITEL.length).toBe(inserted.length - VERS.length);
  });

  it("wehrt unmögliche Bereiche ab", () => {
    expect(() => replaceVerseText(KAPITEL, -1, 5, "x")).toThrow(RangeError);
    expect(() => replaceVerseText(KAPITEL, 5, 999999, "x")).toThrow(RangeError);
    expect(() => replaceVerseText(KAPITEL, 50, 10, "x")).toThrow(RangeError);
  });
});

describe("applyToVerse", () => {
  const GEZEICHNET = "Ịssachar ist ein Esel mit starken Knochen.";

  it("lässt die Änderung durch, solange der Vers derselbe ist", () => {
    const ergebnis = applyToVerse(GEZEICHNET, GEZEICHNET, (t) =>
      applyHighlight(t, ...area(t, "ein Esel"), "rot"),
    );
    expect(ergebnis.ok).toBe(true);
    expect(md(ergebnis)).toContain("==\u{1F534} ein Esel==");
  });

  it("lehnt ab, sobald in der Datei ein anderer Wortlaut steht", () => {
    const inzwischen = "Dann sagte Jakob: Ịssachar ist ein Esel mit starken Knochen.";
    // Dieselben Zahlen wie top — sie zeigen jetzt auf „Iss“ statt auf „ein Esel“.
    const ergebnis = applyToVerse(GEZEICHNET, inzwischen, (t) => applyHighlight(t, 17, 25, "rot"));
    expect(ergebnis.ok).toBe(false);
    expect(ergebnis.ok === false && ergebnis.reason).toContain("geändert");
  });

  it("merkt auch den Unterschied, den nur die Auszeichnung ausmacht", () => {
    // Klartext identisch, Markierungsnummern verschoben — genau der Fall,
    // der `recolorHighlight` und `removeHighlight` danebengreifen liess.
    const mitMarkierung = "==\u{1F534} Ịssachar== ist ein Esel mit starken Knochen.";
    const ergebnis = applyToVerse(GEZEICHNET, mitMarkierung, (t) => removeHighlight(t, 0));
    expect(ergebnis.ok).toBe(false);
  });

  it("reicht die Ablehnung der Operation selbst unverändert weiter", () => {
    const ergebnis = applyToVerse(GEZEICHNET, GEZEICHNET, () => ({ ok: false, reason: "eigener Grund" }));
    expect(ergebnis.ok === false && ergebnis.reason).toBe("eigener Grund");
  });
});
