import { describe, it, expect } from "vitest";
import { BIBLE_BOOKS, bookByNumber } from "../../src/data/bibleBooks";
import { findBook, normalizeBookKey } from "../../src/core/referenceParser";

/**
 * That file may be adjusted by hand at any time — which is exactly why there
 * is a net under it here. A typo in an alias or an abbreviation handed out
 * twice would otherwise only show up while searching.
 */

describe("completeness", () => {
  it("lists 66 books", () => {
    expect(BIBLE_BOOKS).toHaveLength(66);
  });

  it("numbers them without gaps from 1 to 66", () => {
    expect(BIBLE_BOOKS.map((b) => b.number)).toEqual([...Array(66)].map((_, i) => i + 1));
  });

  it("separates the Scriptures at book 40", () => {
    expect(BIBLE_BOOKS.filter((b) => b.testament === "OT")).toHaveLength(39);
    expect(BIBLE_BOOKS.filter((b) => b.testament === "NT")).toHaveLength(27);
    expect(BIBLE_BOOKS.every((b) => (b.number <= 39) === (b.testament === "OT"))).toBe(true);
  });

  it("gives every book a name, short name, folder and chapter count", () => {
    for (const b of BIBLE_BOOKS) {
      expect(b.name, `Buch ${b.number}`).toBeTruthy();
      expect(b.shortName, b.name).toBeTruthy();
      expect(b.folder, b.name).toBeTruthy();
      expect(b.chapters, b.name).toBeGreaterThan(0);
      expect(b.abbreviations.length, b.name).toBeGreaterThan(0);
    }
  });

  it("names the folder as a two-digit number plus name", () => {
    for (const b of BIBLE_BOOKS) {
      expect(b.folder, b.name).toBe(`${String(b.number).padStart(2, "0")} ${b.name}`);
    }
  });
});

describe("uniqueness", () => {
  it("hands out each name only once", () => {
    const names = BIBLE_BOOKS.map((b) => b.name);
    expect(new Set(names).size).toBe(66);
  });

  it("hands out each short name only once", () => {
    const short = BIBLE_BOOKS.map((b) => b.shortName);
    expect(new Set(short).size).toBe(66);
  });

  it("gives no alias to two books", () => {
    const gesehen = new Map<string, string>();
    const kollisionen: string[] = [];

    for (const b of BIBLE_BOOKS) {
      for (const alias of b.abbreviations) {
        const key = normalizeBookKey(alias);
        const before = gesehen.get(key);
        if (before && before !== b.name) {
          kollisionen.push(`"${alias}" gehört zu ${before} und zu ${b.name}`);
        }
        gesehen.set(key, b.name);
      }
    }
    expect(kollisionen).toEqual([]);
  });

  it("lets no alias collide with another book's name", () => {
    const nameKeys = new Map(BIBLE_BOOKS.map((b) => [normalizeBookKey(b.name), b.name]));
    const kollisionen: string[] = [];

    for (const b of BIBLE_BOOKS) {
      for (const alias of b.abbreviations) {
        const match = nameKeys.get(normalizeBookKey(alias));
        if (match && match !== b.name) {
          kollisionen.push(`Alias "${alias}" von ${b.name} trifft Buchnamen ${match}`);
        }
      }
    }
    expect(kollisionen).toEqual([]);
  });

  it("writes every alias in lower case", () => {
    const falsch = BIBLE_BOOKS.flatMap((b) =>
      b.abbreviations.filter((a) => a !== a.toLowerCase()).map((a) => `${b.name}: "${a}"`),
    );
    expect(falsch).toEqual([]);
  });
});

describe("findability", () => {
  it("finds every book by its full name", () => {
    const error = BIBLE_BOOKS.filter((b) => findBook(b.name)?.number !== b.number).map(
      (b) => b.name,
    );
    expect(error).toEqual([]);
  });

  it("finds every book by its short name", () => {
    const error = BIBLE_BOOKS.filter((b) => findBook(b.shortName)?.number !== b.number).map(
      (b) => `${b.name} (${b.shortName})`,
    );
    expect(error).toEqual([]);
  });

  it("finds every book by each of its aliases", () => {
    const error: string[] = [];
    for (const b of BIBLE_BOOKS) {
      for (const alias of b.abbreviations) {
        const match = findBook(alias);
        if (match?.number !== b.number) {
          error.push(`"${alias}" → ${match?.name ?? "nichts"}, erwartet ${b.name}`);
        }
      }
    }
    expect(error).toEqual([]);
  });
});

describe("chapter counts", () => {
  it("knows the well-known landmarks", () => {
    const chapter = (nr: number) => BIBLE_BOOKS[nr - 1].chapters;
    expect(chapter(1)).toBe(50); // 1. Mose
    expect(chapter(19)).toBe(150); // Psalm
    expect(chapter(23)).toBe(66); // Jesaja
    expect(chapter(40)).toBe(28); // Matthäus
    expect(chapter(66)).toBe(22); // Offenbarung
  });

  it("lists exactly five books with one chapter", () => {
    const einkapitlig = BIBLE_BOOKS.filter((b) => b.chapters === 1);
    expect(einkapitlig.map((b) => b.name)).toEqual([
      "Obadja",
      "Philemon",
      "2. Johannes",
      "3. Johannes",
      "Judas",
    ]);
  });

  it("adds up to 1189 chapters", () => {
    // The Bible's known total — catches a transposed digit anywhere.
    expect(BIBLE_BOOKS.reduce((s, b) => s + b.chapters, 0)).toBe(1189);
  });
});

describe("bookByNumber", () => {
  it("returns for every number 1-66 the book with exactly that number", () => {
    for (let n = 1; n <= 66; n++) {
      expect(bookByNumber(n)?.number).toBe(n);
    }
  });

  it("agrees with the order in the array", () => {
    // Die Annahme, die before an drei Stellen im Programm stand.
    for (const book of BIBLE_BOOKS) {
      expect(bookByNumber(book.number)).toBe(book);
    }
  });

  it("returns null outside the canon and for nonsense", () => {
    expect(bookByNumber(0)).toBeNull();
    expect(bookByNumber(67)).toBeNull();
    expect(bookByNumber(-1)).toBeNull();
    expect(bookByNumber(1.5)).toBeNull();
    expect(bookByNumber(Number.NaN)).toBeNull();
  });
});
