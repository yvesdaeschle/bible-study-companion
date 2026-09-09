import { describe, it, expect } from "vitest";
import { load as yamlLoad } from "js-yaml";
import { zitiere, entkleide } from "../../src/core/yaml";

/**
 * An zwei Stellen schreibt das Plugin YAML von Hand — Medien-Index und
 * Versnotiz. Beide hatten die Regel einmal unvollständig: der Medien-Index
 * liess beim Zurücklesen den Rückstrich stehen, die Versnotiz maskierte nur
 * das Anführungszeichen.
 *
 * Geprüft wird deshalb gegen einen echten YAML-Leser, nicht gegen
 * `entkleide` allein — sonst bestätigten sich nur zwei Hälften derselben
 * Fehlvorstellung.
 */
function alsYaml(wert: string): unknown {
  return yamlLoad(`w: ${zitiere(wert)}\n`) as { w: unknown };
}

const durchYaml = (wert: string) => (alsYaml(wert) as { w: unknown }).w;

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

  for (const [name, wert] of faelle) {
    it(`überlebt einen echten YAML-Leser: ${name}`, () => {
      expect(durchYaml(wert)).toBe(wert);
    });

    it(`ist die Umkehrung von entkleide: ${name}`, () => {
      expect(entkleide(zitiere(wert))).toBe(wert);
    });
  }

  it("umschliesst mit doppelten Anführungszeichen", () => {
    expect(zitiere("abc")).toBe('"abc"');
  });
});

describe("entkleide", () => {
  it("lässt einen Wert ohne Anführungszeichen stehen", () => {
    expect(entkleide("  abc  ")).toBe("abc");
  });

  it("versteht einfache Anführungszeichen nach YAML-Regeln", () => {
    // Einfach zitiert kennt YAML keine Rückstrich-Maskierung; `''` ist das
    // Anführungszeichen, und ein Rückstrich bleibt ein Rückstrich.
    expect(entkleide("'a''b'")).toBe("a'b");
    expect(entkleide("'C:\\Pfad'")).toBe("C:\\Pfad");
  });

  it("stört sich nicht an einem einzelnen Anführungszeichen", () => {
    expect(entkleide('"')).toBe('"');
    expect(entkleide("'")).toBe("'");
  });
});
