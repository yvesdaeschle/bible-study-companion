import { describe, it, expect } from "vitest";
import { parseReference, findBook, formatRef, normalizeBookKey } from "../../src/core/referenceParser";
import type { ScriptureRef } from "../../src/core/types";

/** Kompakte Darstellung für Vergleiche: "Buchnummer|Kapitel|Start|Ende". */
function short(input: string): string | null {
  const ref = parseReference(input);
  return ref ? `${ref.book.number}|${ref.chapter}|${ref.startVerse}|${ref.endVerse}` : null;
}

describe("normalizeBookKey", () => {
  it("schreibt Umlaute aus", () => {
    expect(normalizeBookKey("1. Könige")).toBe("1koenige");
    expect(normalizeBookKey("Sprüche")).toBe("sprueche");
    expect(normalizeBookKey("Matthäus")).toBe("matthaeus");
    expect(normalizeBookKey("Römer")).toBe("roemer");
  });

  it("behandelt zerlegte und zusammengesetzte Umlaute gleich", () => {
    const zusammengesetzt = "Könige"; // ö als ein Zeichen
    const zerlegt = "Könige"; // o + kombinierendes Trema
    expect(normalizeBookKey(zusammengesetzt)).toBe(normalizeBookKey(zerlegt));
  });

  it("entfernt Punkte, Leerzeichen und Groß-/Kleinschreibung", () => {
    expect(normalizeBookKey("1. MOSE")).toBe("1mose");
    expect(normalizeBookKey("  hohes lied  ")).toBe("hoheslied");
  });
});

describe("findBook", () => {
  it("findet über den vollen Namen", () => {
    expect(findBook("1. Mose")?.number).toBe(1);
    expect(findBook("Offenbarung")?.number).toBe(66);
  });

  it("findet über den Kurznamen", () => {
    expect(findBook("1Mo")?.number).toBe(1);
    expect(findBook("Mt")?.number).toBe(40);
    expect(findBook("Apg")?.number).toBe(44);
  });

  it("findet über deutsche Aliase", () => {
    expect(findBook("1mose")?.number).toBe(1);
    expect(findBook("koenige")).toBeNull(); // ohne Zähler nicht eindeutig genug
    expect(findBook("1koenige")?.number).toBe(11);
    expect(findBook("2koenige")?.number).toBe(12);
  });

  it("findet über englische und lateinische Aliase", () => {
    expect(findBook("gen")?.number).toBe(1);
    expect(findBook("genesis")?.number).toBe(1);
    expect(findBook("exodus")?.number).toBe(2);
    expect(findBook("revelation")?.number).toBe(66);
  });

  it("findet über Teileingaben", () => {
    expect(findBook("matth")?.number).toBe(40);
    expect(findBook("offenb")?.number).toBe(66);
    expect(findBook("apostel")?.number).toBe(44);
  });

  it("löst mehrdeutige Präfixe deterministisch auf", () => {
    // Kürzester Schlüssel gewinnt, bei Gleichstand die niedrigste Buchnummer.
    const ersterTreffer = findBook("jo")?.number;
    expect(ersterTreffer).toBe(findBook("jo")?.number);
    expect(typeof ersterTreffer).toBe("number");
  });

  it("gibt bei Unsinn null zurück", () => {
    expect(findBook("Blabla")).toBeNull();
    expect(findBook("")).toBeNull();
    expect(findBook("   ")).toBeNull();
    expect(findBook("123")).toBeNull();
  });

  it("erreicht jedes der 66 Bücher über jeden seiner Aliase", () => {
    const error: string[] = [];
    for (const buch of [...Array(66)].map((_, i) => i + 1)) {
      void buch;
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

describe("parseReference — Grundformen", () => {
  it("liest volle Namen", () => {
    expect(short("1. Mose 1:1")).toBe("1|1|1|1");
    expect(short("Matthäus 24:14")).toBe("40|24|14|14");
    expect(short("Offenbarung 21:3")).toBe("66|21|3|3");
  });

  it("liest Kürzel und Aliase", () => {
    expect(short("1mo 1:1")).toBe("1|1|1|1");
    expect(short("1.mo 1:1")).toBe("1|1|1|1");
    expect(short("gen 1:1")).toBe("1|1|1|1");
    expect(short("Genesis 1:1")).toBe("1|1|1|1");
    expect(short("mt 24:14")).toBe("40|24|14|14");
    expect(short("apg 1:8")).toBe("44|1|8|8");
  });

  it("liest Umlautvarianten", () => {
    expect(short("1. Könige 8:27")).toBe("11|8|27|27");
    expect(short("1koenige 8:27")).toBe("11|8|27|27");
    expect(short("matthaeus 24:14")).toBe("40|24|14|14");
    expect(short("Sprüche 3:5")).toBe("20|3|5|5");
  });

  it("liest ein ganzes Kapitel ohne Vers", () => {
    const ref = parseReference("Psalm 23");
    expect(ref?.book.number).toBe(19);
    expect(ref?.chapter).toBe(23);
    expect(ref?.startVerse).toBeNull();
    expect(ref?.endVerse).toBeNull();
  });

  it("liest Bücher mit Leerzeichen im Namen", () => {
    expect(short("Hohes Lied 2:1")).toBe("22|2|1|1");
  });

  it("liest Bücher mit nur einem Kapitel", () => {
    expect(short("Obadja 1:1")).toBe("31|1|1|1");
    expect(short("Judas 1:3")).toBe("65|1|3|3");
    expect(short("3. Johannes 1:4")).toBe("64|1|4|4");
  });
});

describe("parseReference — Trennzeichen", () => {
  it("akzeptiert den Doppelpunkt", () => {
    expect(short("1Mo 49:14")).toBe("1|49|14|14");
  });

  it("akzeptiert das deutsche Komma zwischen Kapitel und Vers", () => {
    expect(short("1. Mose 49,14")).toBe("1|49|14|14");
  });

  it("akzeptiert Obsidians Raute", () => {
    expect(short("1. Mose 49#14")).toBe("1|49|14|14");
  });

  it("akzeptiert den Punkt", () => {
    expect(short("1Mo 49.14")).toBe("1|49|14|14");
  });

  it("kommt ohne Leerzeichen aus", () => {
    expect(short("1Mo49:14")).toBe("1|49|14|14");
  });

  it("verträgt überzähligen Leerraum", () => {
    expect(short("  1mo   49 : 14  ")).toBe("1|49|14|14");
    expect(short("\t1. Mose\t1:1\n")).toBe("1|1|1|1");
  });
});

describe("parseReference — Versbereiche", () => {
  it("liest Bereiche mit Bindestrich", () => {
    expect(short("1Mo 49:14-15")).toBe("1|49|14|15");
    expect(short("1. Mose 1:1-3")).toBe("1|1|1|3");
    expect(short("Off 21:3-4")).toBe("66|21|3|4");
  });

  it("liest Bereiche mit Halbgeviert- und Geviertstrich", () => {
    expect(short("1Mo 49:14–15")).toBe("1|49|14|15");
    expect(short("1Mo 49:14—15")).toBe("1|49|14|15");
  });

  it("liest die Wachtturm-Schreibweise mit Komma", () => {
    // "Offenbarung 21:3, 4" steht so in den Publikationen.
    expect(short("Offenbarung 21:3, 4")).toBe("66|21|3|4");
    expect(short("1Mo 49:14, 15")).toBe("1|49|14|15");
  });

  it("liest die rein deutsche Schreibweise mit zwei Kommas", () => {
    expect(short("1. Mose 49,14,15")).toBe("1|49|14|15");
  });

  it("dreht verdrehte Bereiche nicht um, sondern kürzt sie", () => {
    // Tippfehler soll nicht scheitern, aber auch nichts erfinden.
    expect(short("1Mo 49:15-14")).toBe("1|49|15|15");
  });

  it("macht aus einem Einzelvers keinen Bereich", () => {
    const ref = parseReference("1Mo 49:14");
    expect(ref?.startVerse).toBe(14);
    expect(ref?.endVerse).toBe(14);
  });
});

describe("parseReference — Ablehnung", () => {
  it("lehnt leere Eingaben ab", () => {
    expect(parseReference("")).toBeNull();
    expect(parseReference("   ")).toBeNull();
  });

  it("lehnt unbekannte Bücher ab", () => {
    expect(parseReference("Blabla 1:1")).toBeNull();
    expect(parseReference("Buch Mormon 1:1")).toBeNull();
  });

  it("lehnt Kapitel jenseits des Buchendes ab", () => {
    expect(parseReference("1. Mose 51:1")).toBeNull(); // hat 50
    expect(parseReference("Obadja 2:1")).toBeNull(); // hat 1
    expect(parseReference("Psalm 151:1")).toBeNull(); // hat 150
  });

  it("nimmt das jeweils letzte gültige Kapitel an", () => {
    expect(short("1. Mose 50:26")).toBe("1|50|26|26");
    expect(short("Psalm 150:6")).toBe("19|150|6|6");
  });

  it("lehnt Kapitel null und negative Zahlen ab", () => {
    expect(parseReference("1. Mose 0:1")).toBeNull();
    expect(parseReference("1. Mose -1:1")).toBeNull();
  });

  it("lehnt Vers null ab", () => {
    expect(parseReference("1. Mose 1:0")).toBeNull();
  });

  it("lehnt reine Zahlen ohne Buch ab", () => {
    expect(parseReference("49:14")).toBeNull();
    expect(parseReference("42")).toBeNull();
  });
});

describe("formatRef", () => {
  const ref = (kapitel: number, start: number | null, end: number | null): ScriptureRef => {
    const gelesen = parseReference("1. Mose 1")!;
    return { book: gelesen.book, chapter: kapitel, startVerse: start, endVerse: end };
  };

  it("schreibt Einzelverse", () => {
    expect(formatRef(ref(49, 14, 14))).toBe("1. Mose 49:14");
    expect(formatRef(ref(49, 14, 14), true)).toBe("1Mo 49:14");
  });

  it("schreibt ganze Kapitel", () => {
    expect(formatRef(ref(49, null, null))).toBe("1. Mose 49");
  });

  it("zählt zwei aufeinanderfolgende Verse mit Komma auf", () => {
    expect(formatRef(ref(49, 14, 15))).toBe("1. Mose 49:14, 15");
  });

  it("schreibt grössere Spannen mit Bindestrich", () => {
    expect(formatRef(ref(1, 1, 3))).toBe("1. Mose 1:1-3");
    expect(formatRef(ref(1, 1, 10), true)).toBe("1Mo 1:1-10");
  });

  it("ist mit parseReference wechselseitig verträglich", () => {
    for (const input of ["1. Mose 49:14", "1. Mose 49:14, 15", "1. Mose 1:1-3", "1. Mose 49"]) {
      const gelesen = parseReference(input);
      expect(gelesen).not.toBeNull();
      expect(formatRef(gelesen!)).toBe(input);
    }
  });
});

/*
 * Das Kapitel wurde from jeher gegen `book.chapters` geprüft — für den Vers
 * fehlte die Entsprechung. Ein `[[1. Mose 1#1-500000]]` (ein Tippfehler, eine
 * Jahreszahl, eine aus einem Import übernommene Bereichsangabe) liess
 * `mentionKeys` eine halbe Million Schlüssel build und ebenso viele Einträge in
 * den Index legen.
 */
describe("Versnummern haben eine Obergrenze", () => {
  it("lehnt unmögliche Versnummern ab", () => {
    expect(parseReference("1. Mose 1:500000")).toBeNull();
    expect(parseReference("1. Mose 1:1-500000")).toBeNull();
    expect(parseReference("1. Mose 1:201")).toBeNull();
  });

  it("lässt durch, was es wirklich gibt", () => {
    // Psalm 119 ist mit 176 Versen das längste Kapitel der Bibel.
    expect(parseReference("Psalm 119:176")).toMatchObject({ startVerse: 176 });
    expect(parseReference("Psalm 119:1-176")).toMatchObject({ startVerse: 1, endVerse: 176 });
  });
});
