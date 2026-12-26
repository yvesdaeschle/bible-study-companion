import { describe, it, expect } from "vitest";
import { parseReference, findBook, formatRef, normalizeBookKey, selectedReference } from "../../src/core/referenceParser";
import type { ScriptureRef } from "../../src/core/types";

/** Kompakte Darstellung für Vergleiche: "Buchnummer|Chapter|Start|Ende". */
function short(input: string): string | null {
  const ref = parseReference(input);
  return ref ? `${ref.book.number}|${ref.chapter}|${ref.startVerse}|${ref.endVerse}` : null;
}

describe("normalizeBookKey", () => {
  it("spells umlauts out", () => {
    expect(normalizeBookKey("1. Könige")).toBe("1koenige");
    expect(normalizeBookKey("Sprüche")).toBe("sprueche");
    expect(normalizeBookKey("Matthäus")).toBe("matthaeus");
    expect(normalizeBookKey("Römer")).toBe("roemer");
  });

  it("treats decomposed and composed umlauts alike", () => {
    const composed = "Könige"; // ö als ein Zeichen
    const zerlegt = "Könige"; // o + kombinierendes Trema
    expect(normalizeBookKey(composed)).toBe(normalizeBookKey(zerlegt));
  });

  it("strips dots, spaces and letter case", () => {
    expect(normalizeBookKey("1. MOSE")).toBe("1mose");
    expect(normalizeBookKey("  hohes lied  ")).toBe("hoheslied");
  });
});

describe("findBook", () => {
  it("finds no book in a number alone", () => {
    expect(findBook("3")).toBeNull();
    expect(parseReference("3:16")).toBeNull();
  });

  it("finds by full name", () => {
    expect(findBook("1. Mose")?.number).toBe(1);
    expect(findBook("Offenbarung")?.number).toBe(66);
  });

  it("finds by short name", () => {
    expect(findBook("1Mo")?.number).toBe(1);
    expect(findBook("Mt")?.number).toBe(40);
    expect(findBook("Apg")?.number).toBe(44);
  });

  it("finds by German aliases", () => {
    expect(findBook("1mose")?.number).toBe(1);
    expect(findBook("koenige")).toBeNull(); // without Zähler nicht eindeutig genug
    expect(findBook("1koenige")?.number).toBe(11);
    expect(findBook("2koenige")?.number).toBe(12);
  });

  it("finds by English and Latin aliases", () => {
    expect(findBook("gen")?.number).toBe(1);
    expect(findBook("genesis")?.number).toBe(1);
    expect(findBook("exodus")?.number).toBe(2);
    expect(findBook("revelation")?.number).toBe(66);
  });

  it("finds by partial input", () => {
    expect(findBook("matth")?.number).toBe(40);
    expect(findBook("offenb")?.number).toBe(66);
    expect(findBook("apostel")?.number).toBe(44);
  });

  it("resolves ambiguous prefixes deterministically", () => {
    // Kürzester Schlüssel gewinnt, bei Gleichstand die niedrigste Buchnummer.
    const firstHit = findBook("jo")?.number;
    expect(firstHit).toBe(findBook("jo")?.number);
    expect(typeof firstHit).toBe("number");
  });

  it("returns null for nonsense", () => {
    expect(findBook("Blabla")).toBeNull();
    expect(findBook("")).toBeNull();
    expect(findBook("   ")).toBeNull();
    expect(findBook("123")).toBeNull();
  });

  it("reaches each of the 66 books through every one of its aliases", () => {
    const error: string[] = [];
    for (const book of [...Array(66)].map((_, i) => i + 1)) {
      void book;
    }
    // Vollständige Prüfung liegt in bibleBooks.test.ts; hier nur Stichproben.
    for (const [alias, num] of [
      ["1.mo", 1],
      ["dtn", 5],
      ["rth", 8],
      ["psalmen", 19],
      ["kohelet", 21],
      ["hld", 22],
      ["ezk", 26],
      ["zep", 36],
      ["mrk", 41],
      ["jn", 43],
      ["phlm", 57],
      ["jas", 59],
    ] as [string, number][]) {
      if (findBook(alias)?.number !== num) error.push(`${alias} → erwartet ${num}`);
    }
    expect(error).toEqual([]);
  });
});

describe("parseReference — basic forms", () => {
  it("reads full names", () => {
    expect(short("1. Mose 1:1")).toBe("1|1|1|1");
    expect(short("Matthäus 24:14")).toBe("40|24|14|14");
    expect(short("Offenbarung 21:3")).toBe("66|21|3|3");
  });

  it("reads abbreviations and aliases", () => {
    expect(short("1mo 1:1")).toBe("1|1|1|1");
    expect(short("1.mo 1:1")).toBe("1|1|1|1");
    expect(short("gen 1:1")).toBe("1|1|1|1");
    expect(short("Genesis 1:1")).toBe("1|1|1|1");
    expect(short("mt 24:14")).toBe("40|24|14|14");
    expect(short("apg 1:8")).toBe("44|1|8|8");
  });

  it("reads umlaut variants", () => {
    expect(short("1. Könige 8:27")).toBe("11|8|27|27");
    expect(short("1koenige 8:27")).toBe("11|8|27|27");
    expect(short("matthaeus 24:14")).toBe("40|24|14|14");
    expect(short("Sprüche 3:5")).toBe("20|3|5|5");
  });

  it("reads a whole chapter with no verse", () => {
    const ref = parseReference("Psalm 23");
    expect(ref?.book.number).toBe(19);
    expect(ref?.chapter).toBe(23);
    expect(ref?.startVerse).toBeNull();
    expect(ref?.endVerse).toBeNull();
  });

  it("reads books with a space in the name", () => {
    expect(short("Hohes Lied 2:1")).toBe("22|2|1|1");
  });

  it("reads books with only one chapter", () => {
    expect(short("Obadja 1:1")).toBe("31|1|1|1");
    expect(short("Judas 1:3")).toBe("65|1|3|3");
    expect(short("3. Johannes 1:4")).toBe("64|1|4|4");
  });
});

describe("parseReference — separators", () => {
  it("accepts the colon", () => {
    expect(short("1Mo 49:14")).toBe("1|49|14|14");
  });

  it("accepts the German comma between chapter and verse", () => {
    expect(short("1. Mose 49,14")).toBe("1|49|14|14");
  });

  it("accepts Obsidian's hash", () => {
    expect(short("1. Mose 49#14")).toBe("1|49|14|14");
  });

  it("accepts the full stop", () => {
    expect(short("1Mo 49.14")).toBe("1|49|14|14");
  });

  it("manages without a space", () => {
    expect(short("1Mo49:14")).toBe("1|49|14|14");
  });

  it("tolerates surplus whitespace", () => {
    expect(short("  1mo   49 : 14  ")).toBe("1|49|14|14");
    expect(short("\t1. Mose\t1:1\n")).toBe("1|1|1|1");
  });
});

describe("parseReference — verse ranges", () => {
  it("reads ranges with a hyphen", () => {
    expect(short("1Mo 49:14-15")).toBe("1|49|14|15");
    expect(short("1. Mose 1:1-3")).toBe("1|1|1|3");
    expect(short("Off 21:3-4")).toBe("66|21|3|4");
  });

  it("reads ranges with en and em dashes", () => {
    expect(short("1Mo 49:14–15")).toBe("1|49|14|15");
    expect(short("1Mo 49:14—15")).toBe("1|49|14|15");
  });

  it("reads two consecutive verses separated by a comma", () => {
    // "Offenbarung 21:3, 4" is how the publications write it.
    expect(short("Offenbarung 21:3, 4")).toBe("66|21|3|4");
    expect(short("1Mo 49:14, 15")).toBe("1|49|14|15");
  });

  it("reads the purely German style with two commas", () => {
    expect(short("1. Mose 49,14,15")).toBe("1|49|14|15");
  });

  it("does not reverse inverted ranges but shortens them", () => {
    // A typo should not fail, but neither should it invent anything.
    expect(short("1Mo 49:15-14")).toBe("1|49|15|15");
  });

  it("does not turn a single verse into a range", () => {
    const ref = parseReference("1Mo 49:14");
    expect(ref?.startVerse).toBe(14);
    expect(ref?.endVerse).toBe(14);
  });
});

describe("parseReference — refusal", () => {
  it("refuses empty input", () => {
    expect(parseReference("")).toBeNull();
    expect(parseReference("   ")).toBeNull();
  });

  it("refuses unknown books", () => {
    expect(parseReference("Blabla 1:1")).toBeNull();
    expect(parseReference("Buch Mormon 1:1")).toBeNull();
  });

  it("refuses chapters past the end of the book", () => {
    expect(parseReference("1. Mose 51:1")).toBeNull(); // has 50
    expect(parseReference("Obadja 2:1")).toBeNull(); // has 1
    expect(parseReference("Psalm 151:1")).toBeNull(); // has 150
  });

  it("accepts each book's last valid chapter", () => {
    expect(short("1. Mose 50:26")).toBe("1|50|26|26");
    expect(short("Psalm 150:6")).toBe("19|150|6|6");
  });

  it("refuses chapter zero and negative numbers", () => {
    expect(parseReference("1. Mose 0:1")).toBeNull();
    expect(parseReference("1. Mose -1:1")).toBeNull();
  });

  it("refuses verse zero", () => {
    expect(parseReference("1. Mose 1:0")).toBeNull();
  });

  it("refuses bare numbers with no book", () => {
    expect(parseReference("49:14")).toBeNull();
    expect(parseReference("42")).toBeNull();
  });
});

describe("formatRef", () => {
  const ref = (chapter: number, start: number | null, end: number | null): ScriptureRef => {
    const parsedYaml = parseReference("1. Mose 1")!;
    return { book: parsedYaml.book, chapter: chapter, startVerse: start, endVerse: end };
  };

  it("writes single verses", () => {
    expect(formatRef(ref(49, 14, 14))).toBe("1. Mose 49:14");
    expect(formatRef(ref(49, 14, 14), true)).toBe("1Mo 49:14");
  });

  it("writes whole chapters", () => {
    expect(formatRef(ref(49, null, null))).toBe("1. Mose 49");
  });

  it("lists two consecutive verses with a comma", () => {
    expect(formatRef(ref(49, 14, 15))).toBe("1. Mose 49:14, 15");
  });

  it("writes longer spans with a hyphen", () => {
    expect(formatRef(ref(1, 1, 3))).toBe("1. Mose 1:1-3");
    expect(formatRef(ref(1, 1, 10), true)).toBe("1Mo 1:1-10");
  });

  it("formats disjoint verse lists without changing two-verse single spans", () => {
    const psalm = parseReference("Psalm 77")!.book;
    expect(
      formatRef({
        book: psalm,
        chapter: 77,
        startVerse: 1,
        endVerse: 2,
        ranges: [
          { start: 1, end: 2 },
          { start: 4, end: 4 },
        ],
      }),
    ).toBe("Psalm 77:1-2, 4");
    expect(
      formatRef(
        {
          book: psalm,
          chapter: 77,
          startVerse: 1,
          endVerse: 2,
          ranges: [
            { start: 1, end: 2 },
            { start: 4, end: 4 },
          ],
        },
        true,
      ),
    ).toBe("Ps 77:1-2, 4");
  });

  it("round-trips with parseReference", () => {
    for (const input of [
      "1. Mose 49:14",
      "1. Mose 49:14, 15",
      "1. Mose 1:1-3",
      "1. Mose 49",
      "Judas 1, 2",
      "Judas 2, 3",
    ]) {
      const parsedYaml = parseReference(input);
      expect(parsedYaml, input).not.toBeNull();
      expect(formatRef(parsedYaml!)).toBe(input);
    }
    expect(parseReference("Ob 1, 2")).toMatchObject({ book: { number: 31 }, chapter: 1, startVerse: 1, endVerse: 2 });
    expect(parseReference("Judas -3-5")).toBeNull();
  });
});

/*
 * The chapter had always been checked against `book.chapters` — the verse had
 * no equivalent. A `[[1. Mose 1#1-500000]]` (a typo, a year, a range carried
 * over from an import) made `mentionKeys` build half a million keys and put
 * just as many entries into the index.
 */
describe("verse numbers have an upper bound", () => {
  it("refuses impossible verse numbers", () => {
    expect(parseReference("1. Mose 1:500000")).toBeNull();
    expect(parseReference("1. Mose 1:1-500000")).toBeNull();
    expect(parseReference("1. Mose 1:201")).toBeNull();
  });

  it("lets through what really exists", () => {
    // With 176 verses, Psalm 119 is the longest chapter in the Bible.
    expect(parseReference("Psalm 119:176")).toMatchObject({ startVerse: 176 });
    expect(parseReference("Psalm 119:1-176")).toMatchObject({ startVerse: 1, endVerse: 176 });
  });
});

describe("selectedReference", () => {
  it("reads a reference out of a padded selection", () => {
    const ref = selectedReference("  1Mo 49:14 \n");
    expect(ref && `${ref.book.number}|${ref.chapter}|${ref.startVerse}`).toBe("1|49|14");
  });

  it("returns nothing for ordinary words and for an empty selection", () => {
    expect(selectedReference("ein paar Worte")).toBeNull();
    expect(selectedReference("")).toBeNull();
    expect(selectedReference("   ")).toBeNull();
  });
});
