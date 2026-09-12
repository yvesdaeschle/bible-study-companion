import { describe, it, expect } from "vitest";
import { BIBLE_BOOKS, bookByNumber } from "../../src/data/bibleBooks";
import { findBook, normalizeBookKey } from "../../src/core/referenceParser";

/**
 * Diese Datei darf jederzeit von Hand angepasst werden — genau deshalb steht
 * hier ein Netz darunter. Ein Tippfehler in einem Alias oder eine doppelt
 * vergebene Abkürzung fällt sonst erst beim Suchen auf.
 */

describe("Vollständigkeit", () => {
  it("führt 66 Bücher", () => {
    expect(BIBLE_BOOKS).toHaveLength(66);
  });

  it("nummeriert lückenlos von 1 bis 66", () => {
    expect(BIBLE_BOOKS.map((b) => b.number)).toEqual([...Array(66)].map((_, i) => i + 1));
  });

  it("trennt die Schriften bei Buch 40", () => {
    expect(BIBLE_BOOKS.filter((b) => b.testament === "OT")).toHaveLength(39);
    expect(BIBLE_BOOKS.filter((b) => b.testament === "NT")).toHaveLength(27);
    expect(BIBLE_BOOKS.every((b) => (b.number <= 39) === (b.testament === "OT"))).toBe(true);
  });

  it("gibt jedem Buch Name, Kurzname, Ordner und Kapitelzahl", () => {
    for (const b of BIBLE_BOOKS) {
      expect(b.name, `Buch ${b.number}`).toBeTruthy();
      expect(b.shortName, b.name).toBeTruthy();
      expect(b.folder, b.name).toBeTruthy();
      expect(b.chapters, b.name).toBeGreaterThan(0);
      expect(b.abbreviations.length, b.name).toBeGreaterThan(0);
    }
  });

  it("benennt den Ordner als zweistellige Nummer plus Name", () => {
    for (const b of BIBLE_BOOKS) {
      expect(b.folder, b.name).toBe(`${String(b.number).padStart(2, "0")} ${b.name}`);
    }
  });
});

describe("Eindeutigkeit", () => {
  it("vergibt jeden Namen nur einmal", () => {
    const namen = BIBLE_BOOKS.map((b) => b.name);
    expect(new Set(namen).size).toBe(66);
  });

  it("vergibt jeden Kurznamen nur einmal", () => {
    const kurz = BIBLE_BOOKS.map((b) => b.shortName);
    expect(new Set(kurz).size).toBe(66);
  });

  it("vergibt kein Alias an zwei Bücher", () => {
    const gesehen = new Map<string, string>();
    const kollisionen: string[] = [];

    for (const b of BIBLE_BOOKS) {
      for (const alias of b.abbreviations) {
        const key = normalizeBookKey(alias);
        const vorher = gesehen.get(key);
        if (vorher && vorher !== b.name) {
          kollisionen.push(`"${alias}" gehört zu ${vorher} und zu ${b.name}`);
        }
        gesehen.set(key, b.name);
      }
    }
    expect(kollisionen).toEqual([]);
  });

  it("lässt kein Alias mit dem Namen eines anderen Buches kollidieren", () => {
    const namenKeys = new Map(BIBLE_BOOKS.map((b) => [normalizeBookKey(b.name), b.name]));
    const kollisionen: string[] = [];

    for (const b of BIBLE_BOOKS) {
      for (const alias of b.abbreviations) {
        const treffer = namenKeys.get(normalizeBookKey(alias));
        if (treffer && treffer !== b.name) {
          kollisionen.push(`Alias "${alias}" von ${b.name} trifft Buchnamen ${treffer}`);
        }
      }
    }
    expect(kollisionen).toEqual([]);
  });

  it("schreibt alle Aliase klein", () => {
    const falsch = BIBLE_BOOKS.flatMap((b) =>
      b.abbreviations.filter((a) => a !== a.toLowerCase()).map((a) => `${b.name}: "${a}"`),
    );
    expect(falsch).toEqual([]);
  });
});

describe("Auffindbarkeit", () => {
  it("findet jedes Buch über seinen vollen Namen", () => {
    const fehler = BIBLE_BOOKS.filter((b) => findBook(b.name)?.number !== b.number).map(
      (b) => b.name,
    );
    expect(fehler).toEqual([]);
  });

  it("findet jedes Buch über seinen Kurznamen", () => {
    const fehler = BIBLE_BOOKS.filter((b) => findBook(b.shortName)?.number !== b.number).map(
      (b) => `${b.name} (${b.shortName})`,
    );
    expect(fehler).toEqual([]);
  });

  it("findet jedes Buch über jedes seiner Aliase", () => {
    const fehler: string[] = [];
    for (const b of BIBLE_BOOKS) {
      for (const alias of b.abbreviations) {
        const treffer = findBook(alias);
        if (treffer?.number !== b.number) {
          fehler.push(`"${alias}" → ${treffer?.name ?? "nichts"}, erwartet ${b.name}`);
        }
      }
    }
    expect(fehler).toEqual([]);
  });
});

describe("Kapitelzahlen", () => {
  it("kennt die bekannten Eckwerte", () => {
    const kapitel = (nr: number) => BIBLE_BOOKS[nr - 1].chapters;
    expect(kapitel(1)).toBe(50); // 1. Mose
    expect(kapitel(19)).toBe(150); // Psalm
    expect(kapitel(23)).toBe(66); // Jesaja
    expect(kapitel(40)).toBe(28); // Matthäus
    expect(kapitel(66)).toBe(22); // Offenbarung
  });

  it("führt genau fünf Bücher mit einem Kapitel", () => {
    const einkapitlig = BIBLE_BOOKS.filter((b) => b.chapters === 1);
    expect(einkapitlig.map((b) => b.name)).toEqual([
      "Obadja",
      "Philemon",
      "2. Johannes",
      "3. Johannes",
      "Judas",
    ]);
  });

  it("summiert sich auf 1189 Kapitel", () => {
    // Bekannter Gesamtwert der Bibel — fängt einen Zahlendreher irgendwo.
    expect(BIBLE_BOOKS.reduce((s, b) => s + b.chapters, 0)).toBe(1189);
  });
});

describe("bookByNumber", () => {
  it("liefert für jede Nummer 1-66 das Buch mit genau dieser Nummer", () => {
    for (let n = 1; n <= 66; n++) {
      expect(bookByNumber(n)?.number).toBe(n);
    }
  });

  it("deckt sich mit der Reihenfolge im Feld", () => {
    // Die Annahme, die vorher an drei Stellen im Programm stand.
    for (const buch of BIBLE_BOOKS) {
      expect(bookByNumber(buch.number)).toBe(buch);
    }
  });

  it("liefert null ausserhalb des Kanons und bei Unsinn", () => {
    expect(bookByNumber(0)).toBeNull();
    expect(bookByNumber(67)).toBeNull();
    expect(bookByNumber(-1)).toBeNull();
    expect(bookByNumber(1.5)).toBeNull();
    expect(bookByNumber(Number.NaN)).toBeNull();
  });
});
