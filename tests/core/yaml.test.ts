import { describe, it, expect } from "vitest";
import { load as yamlLoad } from "js-yaml";
import { zitiere, strip } from "../../src/core/yaml";

/**
 * An zwei Stellen schreibt das Plugin YAML from Hand — Medien-Index und
 * Versnotiz. Beide hatten die Regel einmal unvollständig: der Medien-Index
 * liess beim Zurücklesen den Rückstrich stehen, die Versnotiz maskierte nur
 * das Anführungszeichen.
 *
 * Geprüft wird deshalb gegen einen echten YAML-Leser, nicht gegen
 * `strip` allein — sonst bestätigten sich nur zwei Hälften derselben
 * Fehlvorstellung.
 */
function asYaml(value: string): unknown {
  return yamlLoad(`w: ${zitiere(value)}\n`) as { w: unknown };
}

const durchYaml = (value: string) => (asYaml(value) as { w: unknown }).w;

describe("zitiere", () => {
  const faelle: [string, string][] = [
    ["gewöhnlicher Text", "Karte des Zuteilungsgebiets"],
    ["Doppelpunkt", "1Mo 49:14"],
    ["Anführungszeichen", 'Titel mit "Zitat"'],
    ["Rückstrich", "C:\\Pfad\\Datei.png"],
    ["Rückstrich vor Anführungszeichen", 'a\\"b'],
    ["Zeilenumbruch", "erste Zeile\nzweite Zeile"],
    ["Wagenrücklauf", "erste\r\nzweite"],
    ["Tabulator", "vor\tnach"],
    ["Raute und Klammern", "# [[1. Mose 49#14]]"],
    ["leerer Wert", ""],
    ["nur Leerzeichen", "   "],
    ["Sonderzeichen der NWÜ", "Ịssachar und Sẹbulon"],
    ["Emoji", "🔴 markiert"],
  ];

  for (const [name, value] of faelle) {
    it(`überlebt einen echten YAML-Leser: ${name}`, () => {
      expect(durchYaml(value)).toBe(value);
    });

    it(`ist die Umkehrung von entkleide: ${name}`, () => {
      expect(strip(zitiere(value))).toBe(value);
    });
  }

  it("umschliesst mit doppelten Anführungszeichen", () => {
    expect(zitiere("abc")).toBe('"abc"');
  });
});

describe("entkleide", () => {
  it("lässt einen Wert ohne Anführungszeichen stehen", () => {
    expect(strip("  abc  ")).toBe("abc");
  });

  it("versteht einfache Anführungszeichen nach YAML-Regeln", () => {
    // Einfach zitiert kennt YAML keine Rückstrich-Maskierung; `''` ist das
    // Anführungszeichen, und ein Rückstrich bleibt ein Rückstrich.
    expect(strip("'a''b'")).toBe("a'b");
    expect(strip("'C:\\Pfad'")).toBe("C:\\Pfad");
  });

  it("stört sich nicht an einem einzelnen Anführungszeichen", () => {
    expect(strip('"')).toBe('"');
    expect(strip("'")).toBe("'");
  });
});
