import { describe, it, expect } from "vitest";
import { load as yamlLoad } from "js-yaml";
import { quote, strip } from "../../src/core/yaml";

/**
 * The plugin writes YAML by hand in two places — the media index and verse
 * notes. Both had an incomplete version of the rule once: the media index left
 * the backslash standing on read-back, the verse note escaped only the quote.
 *
 * So the check runs against a real YAML parser and not against `strip` alone —
 * otherwise two halves of the same misconception would just confirm each
 * other.
 */
function asYaml(value: string): unknown {
  return yamlLoad(`w: ${quote(value)}\n`) as { w: unknown };
}

const durchYaml = (value: string) => (asYaml(value) as { w: unknown }).w;

describe("quote", () => {
  const cases: [string, string][] = [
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
    ["Sonderzeichen mit Unterpunkt", "Ịssachar und Sẹbulon"],
    ["Emoji", "🔴 markiert"],
  ];

  for (const [name, value] of cases) {
    it(`überlebt einen echten YAML-Leser: ${name}`, () => {
      expect(durchYaml(value)).toBe(value);
    });

    it(`ist die Umkehrung von entkleide: ${name}`, () => {
      expect(strip(quote(value))).toBe(value);
    });
  }

  it("wraps in double quotes", () => {
    expect(quote("abc")).toBe('"abc"');
  });
});

describe("entkleide", () => {
  it("leaves an unquoted value standing", () => {
    expect(strip("  abc  ")).toBe("abc");
  });

  it("understands single quotes by YAML's rules", () => {
    // Single-quoted YAML has no backslash escaping; `''` is the quote, and a
    // backslash stays a backslash.
    expect(strip("'a''b'")).toBe("a'b");
    expect(strip("'C:\\Pfad'")).toBe("C:\\Pfad");
  });

  it("is not troubled by a single quote character", () => {
    expect(strip('"')).toBe('"');
    expect(strip("'")).toBe("'");
  });

  it("does not unquote a double-quoted string whose closing quote is escaped", () => {
    expect(strip('"foo\\"')).toBe('"foo\\"');
    expect(strip('"foo\\\\"')).toBe("foo\\");
  });

  it("escapes DEL and C1 control characters so YAML round-trips stay valid", () => {
    for (const value of ["a\x7fb", "a\u0085b", "a\u009fb"]) {
      expect(durchYaml(value)).toBe(value);
      expect(strip(quote(value))).toBe(value);
    }
  });
});
