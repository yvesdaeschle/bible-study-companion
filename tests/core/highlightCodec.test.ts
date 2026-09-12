import { describe, it, expect } from "vitest";
import {
  parse,
  serialize,
  plain,
  wrap,
  hasHighlight,
  COLOR_EMOJI,
  FALLBACK_COLOR,
} from "../../src/core/highlightCodec";
import { HIGHLIGHT_COLORS } from "../../src/core/types";

const VERSE_14 =
  "Ịssachar ist ein Esel mit starken Knochen, der sich zwischen den beiden Satteltaschen hinlegt.";

describe("Farbemoji", () => {
  it("benutzt genau die erwarteten Codepunkte", () => {
    // Ein falsch kopiertes Emoji fällt sonst erst auf, wenn eine Bibeldatei
    // bereits damit beschrieben wurde.
    expect(COLOR_EMOJI.gelb.codePointAt(0)).toBe(0x1f7e1);
    expect(COLOR_EMOJI.gruen.codePointAt(0)).toBe(0x1f7e2);
    expect(COLOR_EMOJI.blau.codePointAt(0)).toBe(0x1f535);
    expect(COLOR_EMOJI.lila.codePointAt(0)).toBe(0x1f7e3);
    expect(COLOR_EMOJI.orange.codePointAt(0)).toBe(0x1f7e0);
    expect(COLOR_EMOJI.rot.codePointAt(0)).toBe(0x1f534);
  });

  it("kennt für jede Farbe genau ein Emoji", () => {
    const emojis = HIGHLIGHT_COLORS.map((f) => COLOR_EMOJI[f]);
    expect(emojis).toHaveLength(6);
    expect(new Set(emojis).size).toBe(6);
  });

  it("besteht aus je einem Zeichen, nicht aus halben Surrogaten", () => {
    for (const color of HIGHLIGHT_COLORS) {
      expect([...COLOR_EMOJI[color]]).toHaveLength(1);
    }
  });
});

describe("parse", () => {
  it("gibt reinen Text unverändert als ein Segment zurück", () => {
    const segments = parse(VERSE_14);
    expect(segments).toHaveLength(1);
    expect(segments[0].text).toBe(VERSE_14);
    expect(segments[0].color).toBeUndefined();
  });

  it("trennt Text vor, in und nach der Markierung", () => {
    const segments = parse("Ịssachar ist ==🔴 ein Esel mit starken Knochen==, der sich …");
    expect(segments).toHaveLength(3);
    expect(segments[0]).toEqual({ text: "Ịssachar ist " });
    expect(segments[1]).toEqual({ text: "ein Esel mit starken Knochen", color: "rot" });
    expect(segments[2]).toEqual({ text: ", der sich …" });
  });

  it("erkennt alle sechs Farben", () => {
    for (const color of HIGHLIGHT_COLORS) {
      const segments = parse(`a ==${COLOR_EMOJI[color]} b== c`);
      expect(segments[1].color).toBe(color);
      expect(segments[1].text).toBe("b");
    }
  });

  it("liest mehrere Markierungen im selben Vers", () => {
    const segments = parse("a ==🔴 rot== b ==🔵 blau== c");
    const highlighted = segments.filter((s) => s.color);
    expect(highlighted).toHaveLength(2);
    expect(highlighted[0]).toMatchObject({ text: "rot", color: "rot" });
    expect(highlighted[1]).toMatchObject({ text: "blau", color: "blau" });
  });

  it("behandelt eine Markierung ohne Emoji als vorgefunden, nicht als gelb gesetzt", () => {
    // Im Vault stehen from Hand gesetzte ==…== without Farbe. Sie bekommen eine
    // Anzeigefarbe, behalten aber die Kennzeichnung, dass keine im Text steht.
    const segments = parse("a ==ohne Emoji== b");
    expect(segments[1].color).toBe(FALLBACK_COLOR);
    expect(segments[1].implicitColor).toBe(true);
  });

  it("verträgt Leerraum zwischen Emoji und Text", () => {
    expect(parse("==🔴   Text==")[0].text).toBe("Text");
    expect(parse("==🔴\tText==")[0].text).toBe("Text");
  });

  it("gibt bei leerer Eingabe nichts zurück", () => {
    expect(parse("")).toEqual([]);
  });

  it("lässt ein einzelnes = unberührt", () => {
    const segments = parse("2 = 1 + 1");
    expect(segments).toHaveLength(1);
    expect(segments[0].color).toBeUndefined();
  });

  it("lässt eine unabgeschlossene Markierung als Text stehen", () => {
    const segments = parse("a ==offen ohne Ende");
    expect(segments).toHaveLength(1);
    expect(segments[0].text).toBe("a ==offen ohne Ende");
  });
});

describe("serialize", () => {
  it("baut die kanonische Form", () => {
    expect(serialize([{ text: "a " }, { text: "b", color: "rot" }, { text: " c" }])).toBe(
      "a ==🔴 b== c",
    );
  });

  it("schreibt Markierungen ohne Emoji auch ohne Emoji zurück", () => {
    const original = "a ==von Hand== b";
    expect(serialize(parse(original))).toBe(original);
  });

  it("überlebt den Hin- und Rückweg zeichengenau", () => {
    for (const color of HIGHLIGHT_COLORS) {
      const original = `Ịssachar ist ==${COLOR_EMOJI[color]} ein Esel== hier.`;
      expect(serialize(parse(original))).toBe(original);
    }
  });

  it("zerstört das Emoji nicht", () => {
    // Ohne u-Flag bräche hier das Surrogatpaar auseinander.
    const original = "A ==🔴 B== C";
    const back = serialize(parse(original));
    expect(back).toBe(original);
    expect(back).toContain("🔴");
    expect(back).not.toContain("\ud83d\ud83d");
  });

  it("überlebt den Rückweg bei mehreren Markierungen", () => {
    const original = "a ==🔴 eins== b ==🟢 zwei== c ==🔵 drei== d";
    expect(serialize(parse(original))).toBe(original);
  });

  it("erhält Sonderzeichen der Neuen-Welt-Übersetzung", () => {
    const original = "==🟠 Ịssachar== und ==🟣 Sẹbulon== und Schịlo";
    expect(serialize(parse(original))).toBe(original);
  });
});

describe("plain", () => {
  it("entfernt Markierung und Emoji restlos", () => {
    expect(plain("Ịssachar ist ==🔴 ein Esel==, der …")).toBe("Ịssachar ist ein Esel, der …");
  });

  it("lässt unmarkierten Text unverändert", () => {
    expect(plain(VERSE_14)).toBe(VERSE_14);
  });

  it("hinterlässt weder Gleichheitszeichen noch Emoji", () => {
    const ergebnis = plain("a ==🔴 b== c ==🟢 d== e");
    expect(ergebnis).toBe("a b c d e");
    expect(ergebnis).not.toMatch(/==/);
    expect(ergebnis).not.toMatch(/[\u{1F534}-\u{1F7E3}]/u);
  });

  it("räumt auch Markierungen ohne Emoji ab", () => {
    expect(plain("a ==von Hand== b")).toBe("a von Hand b");
  });
});

describe("wrap und hasHighlight", () => {
  it("erzeugt die kanonische Markierung", () => {
    expect(wrap("Text", "rot")).toBe("==🔴 Text==");
  });

  it("ist mit parse verträglich", () => {
    for (const color of HIGHLIGHT_COLORS) {
      const segments = parse(wrap("Probe", color));
      expect(segments).toHaveLength(1);
      expect(segments[0]).toEqual({ text: "Probe", color: color });
    }
  });

  it("erkennt Markierungen zuverlässig", () => {
    expect(hasHighlight(VERSE_14)).toBe(false);
    expect(hasHighlight("a ==🔴 b== c")).toBe(true);
    expect(hasHighlight("a ==ohne Emoji== c")).toBe(true);
    expect(hasHighlight("2 = 1 + 1")).toBe(false);
  });
});
