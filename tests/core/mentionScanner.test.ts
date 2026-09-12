import { describe, it, expect } from "vitest";
import {
  findMentions,
  linkZiel,
  mentionCoversVerse,
  mentionKeys,
  verseKey,
} from "../../src/core/mentionScanner";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";

const book = (nr: number) => BIBLE_BOOKS[nr - 1];

describe("Wiki-Links", () => {
  it("findet die Hauptkonvention des Vaults", () => {
    const [match] = findMentions("Wie in [[1. Mose 49#14]] zu lesen ist.");
    expect(match.book.number).toBe(1);
    expect(match.chapter).toBe(49);
    expect(match.startVerse).toBe(14);
    expect(match.endVerse).toBe(14);
    expect(match.form).toBe("wikilink");
  });

  it("findet Links mit Alias", () => {
    const [match] = findMentions("siehe [[Richter 5#15|15]]");
    expect(match.book.number).toBe(7);
    expect(match.startVerse).toBe(15);
  });

  it("findet Bereiche", () => {
    const [match] = findMentions("[[1. Mose 49#14-15]]");
    expect(match.startVerse).toBe(14);
    expect(match.endVerse).toBe(15);
  });

  it("findet Links mit Kurznamen", () => {
    const [match] = findMentions("[[1Mo 49:14]]");
    expect(match.book.number).toBe(1);
    expect(match.startVerse).toBe(14);
  });

  it("übergeht Kapitel-Links ohne Vers", () => {
    // "[[1. Mose 49]]" names a chapter; otherwise it would appear on every verse.
    expect(findMentions("[[1. Mose 49]] und [[1. Mose]]")).toEqual([]);
  });

  it("übergeht Links auf gewöhnliche Notizen", () => {
    expect(findMentions("[[Issachar war bereit]] und [[Sterbebettprophezeiung]]")).toEqual([]);
  });

  it("findet mehrere Links in einer Zeile", () => {
    const match = findMentions("[[2. Samuel 2#4]] und [[1. Chronika 12#32]]");
    expect(match).toHaveLength(2);
    expect(match[0].book.number).toBe(10);
    expect(match[1].book.number).toBe(13);
  });
});

describe("Fliesstext", () => {
  it("findet Kurznamen mit Doppelpunkt", () => {
    const [match] = findMentions("Vergleiche 1Mo 49:14 dazu.");
    expect(match.book.number).toBe(1);
    expect(match.startVerse).toBe(14);
    expect(match.form).toBe("plain");
  });

  it("findet volle Namen", () => {
    const [match] = findMentions("In 1. Mose 49:14 steht es.");
    expect(match.book.number).toBe(1);
    expect(match.matchText).toContain("1. Mose 49:14");
  });

  it("findet Bereiche", () => {
    const [match] = findMentions("1Mo 49:14-15 zeigt es.");
    expect(match.endVerse).toBe(15);
  });

  it("findet die deutsche Kommaform", () => {
    const [match] = findMentions("Siehe 1. Mose 49,14 dazu.");
    expect(match.startVerse).toBe(14);
  });

  it("übergeht Buchnamen ohne Stellenangabe", () => {
    expect(findMentions("Das Buch 1. Mose erzählt viel.")).toEqual([]);
    expect(findMentions("Matthäus schrieb sein Evangelium.")).toEqual([]);
  });

  it("verwechselt Uhrzeiten und Zahlen nicht mit Bibelstellen", () => {
    expect(findMentions("Um 14:30 Uhr, Verhältnis 3:1, Seite 22:5.")).toEqual([]);
  });

  it("zählt eine Stelle im Wiki-Link nicht doppelt", () => {
    // The running-text expression must not reach into the link.
    const match = findMentions("[[1. Mose 49#14]]");
    expect(match).toHaveLength(1);
    expect(match[0].form).toBe("wikilink");
  });
});

describe("Zeilennummern und Reihenfolge", () => {
  const DOKUMENT = `Erste Zeile ohne Stelle.

Hier steht [[1. Mose 49#14]] mitten im Text.

Und weiter unten noch 1Mo 49:15 als Fliesstext.
`;

  it("meldet die richtige Zeile", () => {
    const match = findMentions(DOKUMENT);
    expect(match[0].line).toBe(3);
    expect(match[1].line).toBe(5);
  });

  it("liefert in Lesereihenfolge", () => {
    const match = findMentions(DOKUMENT);
    expect(match.map((t) => t.offset)).toEqual([...match.map((t) => t.offset)].sort((a, b) => a - b));
  });

  it("zeigt mit offset auf den Treffer", () => {
    for (const match of findMentions(DOKUMENT)) {
      expect(DOKUMENT.slice(match.offset, match.offset + match.matchText.length)).toBe(
        match.matchText,
      );
    }
  });
});

describe("Zuordnung zu einem Vers", () => {
  const [area] = findMentions("[[1. Mose 49#14-15]]");

  it("deckt jeden Vers des Bereichs ab", () => {
    expect(mentionCoversVerse(area, book(1), 49, 14)).toBe(true);
    expect(mentionCoversVerse(area, book(1), 49, 15)).toBe(true);
  });

  it("deckt Verse daneben nicht ab", () => {
    expect(mentionCoversVerse(area, book(1), 49, 13)).toBe(false);
    expect(mentionCoversVerse(area, book(1), 49, 16)).toBe(false);
  });

  it("unterscheidet Kapitel und Buch", () => {
    expect(mentionCoversVerse(area, book(1), 48, 14)).toBe(false);
    expect(mentionCoversVerse(area, book(2), 49, 14)).toBe(false);
  });

  it("erzeugt für jeden abgedeckten Vers einen Schlüssel", () => {
    expect(mentionKeys(area)).toEqual(["1. Mose 49:14", "1. Mose 49:15"]);
  });

  it("baut Schlüssel einheitlich", () => {
    expect(verseKey(book(40), 24, 14)).toBe("Matthäus 24:14");
  });
});

describe("Auszüge aus dem echten Vault", () => {
  it("findet die Stellen aus „Issachar war bereit…“", () => {
    const text =
      'Issachar, der sechste Sohn Jakobs, wurde in der [[Sterbebettprophezeiung]] ^[um 1711 v.u.Z.] als "ein Esel mit starken Knochen" ([[1. Mose 49#14]]) bezeichnet.';
    const match = findMentions(text);
    expect(match).toHaveLength(1);
    expect(match[0].startVerse).toBe(14);
  });

  it("findet die Stellen aus „Der Stamm Issachar…“", () => {
    const text =
      "David von den älteren Männern von Juda zum König gesalbt ([[2. Samuel 2#4]]). Zur selben Zeit wurde Isch-Boscheth König ([[2. Samuel 2#10]]).";
    const match = findMentions(text);
    expect(match.map((t) => t.startVerse)).toEqual([4, 10]);
  });

  it("lässt eine Fussnote in eckigen Klammern unberührt", () => {
    expect(findMentions("^[um 1711 v.u.Z.]")).toEqual([]);
  });

  it("verträgt ein leeres Dokument", () => {
    expect(findMentions("")).toEqual([]);
  });
});

describe("Fundstellen im Frontmatter", () => {
  const note = [
    "---",
    'verse: "[[1. Mose 49#14|1Mo 49:14]]"',
    'siehe: "[[Matthäus 24#14]]"',
    "---",
    "",
    "Im Rumpf steht 1. Mose 49:15.",
    "",
  ].join("\n");

  it("findet sie normalerweise mit", () => {
    const all = findMentions(note);
    expect(all.map((m) => `${m.book.shortName} ${m.chapter}:${m.startVerse}`)).toEqual([
      "1Mo 49:14",
      "Mt 24:14",
      "1Mo 49:15",
    ]);
  });

  it("übergeht sie mit skipFrontmatter", () => {
    const nurRumpf = findMentions(note, { skipFrontmatter: true });
    expect(nurRumpf.map((m) => `${m.book.shortName} ${m.chapter}:${m.startVerse}`)).toEqual([
      "1Mo 49:15",
    ]);
  });

  it("lässt die Positionen absolut, damit der Auszug stimmt", () => {
    const [match] = findMentions(note, { skipFrontmatter: true });
    expect(note.slice(match.offset, match.offset + match.matchText.length)).toBe(
      match.matchText,
    );
  });

  it("stört sich nicht an einer Datei ganz ohne Frontmatter", () => {
    const without = "Nur Text mit 1. Mose 49:14 darin.";
    expect(findMentions(without, { skipFrontmatter: true })).toHaveLength(1);
  });
});

describe("Mehrdeutige Kurzformen", () => {
  const stumm = [
    "Wir treffen uns am 3, 4 oder 5 Personen stark.",
    "Das ist mal 3, 5 so viel.",
    "Es ist da 2, 3 Wochen her.",
    "na 1, 2, 3 — los!",
    "Die Datei heisst hi 3,4.txt",
    "Termin Mi 5, 6 Uhr",
    "Ich weiss nicht, ob 2, 3 kommen.",
  ];

  it.each(stumm)("hält still bei %j", (satz) => {
    expect(findMentions(satz)).toEqual([]);
  });

  it("findet dieselben Bücher weiterhin mit Doppelpunkt", () => {
    const match = findMentions("Siehe Mi 5:6, Mal 3:10 und Da 2:44.");
    expect(match.map((m) => `${m.book.shortName} ${m.chapter}:${m.startVerse}`)).toEqual([
      "Mi 5:6",
      "Mal 3:10",
      "Da 2:44",
    ]);
  });

  it("lässt ausgeschriebene Namen mit Komma unangetastet", () => {
    const match = findMentions("Micha 5, 6 und Maleachi 3, 10 und Daniel 2, 44");
    expect(match.map((m) => `${m.book.shortName} ${m.chapter}:${m.startVerse}`)).toEqual([
      "Mi 5:6",
      "Mal 3:10",
      "Da 2:44",
    ]);
  });

  it("greift nicht in Wiki-Links ein — dort ist die Absicht eindeutig", () => {
    const match = findMentions("[[Mi 5#6]]");
    expect(match).toHaveLength(1);
    expect(match[0].form).toBe("wikilink");
  });
});

describe("Ein Treffer bleibt in seiner Zeile", () => {
  it("verschmilzt zwei Listenpunkte nicht zu einem Bereich", () => {
    const note = "- Jes 40:8\n\n- 12 Punkte\n";
    const [match] = findMentions(note);
    expect(match.matchText).toBe("Jes 40:8");
    expect(match.startVerse).toBe(8);
    expect(match.endVerse).toBe(8);
    expect(mentionKeys(match)).toEqual(["Jesaja 40:8"]);
  });

  it("nimmt den Aufzählungsstrich der nächsten Zeile nicht mit", () => {
    const note = "\t- Jes 40:8\n\n- 2Ti 3:16, 17\n";
    const match = findMentions(note);
    expect(match.map((m) => m.matchText)).toEqual(["Jes 40:8", "2Ti 3:16"]);
  });

  it("liest im Fliesstext keinen Bereich mit Komma", () => {
    // Deliberate: "Jes 40:8, 12 Punkte" would otherwise be Isaiah 40:8-12
    // again. The first verse is found, the following one is not — that is the
    // price of a list not inventing verses. In wiki links and in the input
    // field the comma form still holds.
    const [match] = findMentions("Siehe 2Ti 3:16, 17 dazu.");
    expect(match.startVerse).toBe(16);
    expect(match.endVerse).toBe(16);
  });

  it("findet einen Bereich weiterhin, wenn er in einer Zeile steht", () => {
    const [match] = findMentions("Siehe Jes 40:8-11 dazu.");
    expect(match.startVerse).toBe(8);
    expect(match.endVerse).toBe(11);
  });

  it("lässt sich von einem Zeilenumbruch zwischen Buch und Kapitel nicht täuschen", () => {
    expect(findMentions("Jesaja\n40:8")).toEqual([]);
  });

  it("hält den Treffer so kurz, dass der Auszug ihn zeigen kann", () => {
    const note = "Absatz eins mit Jes 40:8\n\nAbsatz zwei.";
    const [match] = findMentions(note);
    expect(match.matchText).not.toContain("\n");
  });
});

/**
 * The cost grows with the number of hits — not with its square.
 *
 * Before, every hit counted line breaks from the top, and every running-text
 * match ran over all the wiki links so far. Measured: 1000 hits 50 ms, 2000
 * 172 ms, 4000 842 ms, 8000 2757 ms. Since `indexFileInto` does not yield
 * within a file, the interface froze for exactly that long — and again after
 * every save.
 */
describe("findMentions — Aufwand", () => {
  function largeFile(count: number): string {
    const lines: string[] = [];
    for (let i = 0; i < count; i++) {
      lines.push(`Absatz ${i}: siehe 1Mo 49:14 und [[Matthäus 24#14]] dazu.\n`);
    }
    return lines.join("\n");
  }

  /*
   * An absolute bound, not a growth ratio — and one instead of two.
   *
   * Two guards used to stand here, and with the quadratic put back in for a
   * trial neither of them held:
   *
   *   "well under a second" (< 500 ms)   passed in 267 ms. Green.
   *   "does not grow disproportionately" was green in two runs out of six.
   *
   * The second failed on the floor meant to protect it against noise:
   * `Math.max(20, small) * 12` lifts the bound to 240 ms on a fast small
   * measurement, while the healthy version needs 6–9 ms. The bound therefore
   * stood at thirty times healthy and right in the bug's spread. A guard that
   * rolls dice only reassures.
   *
   * Measured against the same file (4000 paragraphs, 8000 hits):
   *
   *     healthy             6–9 ms
   *     with the quadratic  254–491 ms
   *
   * A fixed limit at 60 ms has a factor of 7 against noise and a factor of 4
   * against the bug. The same construction as the guard over
   * `extractSnippet`, which holds for the same reason.
   */
  it("braucht für 8000 Fundstellen keine 60 ms", () => {
    findMentions(largeFile(500)); // warmlaufen, damit der Ausdruck übersetzt ist

    const text = largeFile(4000);
    const begonnen = performance.now();
    const hits = findMentions(text);
    const gebraucht = performance.now() - begonnen;

    expect(hits.length).toBe(8000);
    expect(
      gebraucht,
      `${hits.length} Fundstellen in ${gebraucht.toFixed(0)} ms`,
    ).toBeLessThan(60);
  }, 120000);
});

describe("findMentions — Zeilennummern", () => {
  it("zählt die Zeile der ersten Fundstelle ab 1", () => {
    expect(findMentions("1Mo 49:14 steht hier.")[0].line).toBe(1);
  });

  it("zählt über viele Zeilen hinweg richtig", () => {
    const text = `${"Füllzeile\n".repeat(500)}Siehe 1Mo 49:14.`;
    expect(findMentions(text)[0].line).toBe(501);
  });

  it("trifft die Zeile, wenn die Fundstelle direkt am Zeilenanfang steht", () => {
    const text = "eins\nzwei\n1Mo 49:14 am Anfang der dritten Zeile";
    expect(findMentions(text)[0].line).toBe(3);
  });

  it("zählt Leerzeilen mit", () => {
    const text = "eins\n\n\nSiehe 1Mo 49:14.";
    expect(findMentions(text)[0].line).toBe(4);
  });

  it("gibt jeder Fundstelle ihre eigene Zeile", () => {
    const text = "[[1. Mose 49#14]]\nText\nSiehe Mt 24:14 dazu.\n\n[[Psalm 23#1]]";
    expect(findMentions(text).map((f) => f.line)).toEqual([1, 3, 5]);
  });
});

/*
 * After rendering, all that remains of `[[1. Mose 1#1-3]]` is an `<a>`.
 *
 * The study pane recognises it again by its target — exactly what Obsidian
 * writes into `data-href`.
 */
describe("linkZiel", () => {
  it("liest das Ziel eines Wiki-Links", () => {
    expect(linkZiel("[[1. Mose 1#1-3]]")).toBe("1. Mose 1#1-3");
  });

  it("lässt einen Anzeigetext weg", () => {
    expect(linkZiel("[[Richter 5#15|15]]")).toBe("Richter 5#15");
  });

  it("nimmt auch eine Einbettung", () => {
    expect(linkZiel("![[1. Mose 1#1-3]]")).toBe("1. Mose 1#1-3");
  });

  it("gibt bei einer Fliesstext-Stelle null zurück", () => {
    expect(linkZiel("1Mo 49:14")).toBeNull();
    expect(linkZiel("Gen 1:10")).toBeNull();
  });

  it("passt zu dem, was findMentions als Wortlaut liefert", () => {
    const [wiki] = findMentions("Siehe [[1. Mose 49#14|1Mo 49:14]] dazu.");
    expect(linkZiel(wiki.matchText)).toBe("1. Mose 49#14");
    const [fliess] = findMentions("Siehe 1Mo 49:14 dazu.");
    expect(linkZiel(fliess.matchText)).toBeNull();
  });
});

/*
 * Decomposed umlauts in running text.
 *
 * The expression runs against the raw file content, and on macOS an umlaut
 * arrives either as one character or as a letter plus a combining diaeresis,
 * depending on the source. Wiki links were never affected — they go through
 * `parseReference` and hence through `normalizeBookKey`. Running text was:
 * Matthäus, Römer, Sprüche, 1./2. Könige and Hebräer are the books concerned.
 */
describe("findMentions — beide Unicode-Schreibweisen", () => {
  const withUmlaut = [
    "Siehe Matthäus 24:14 dazu.",
    "Vergleiche Römer 8:28 damit.",
    "In Sprüche 4:18 steht es.",
    "Nach 1. Könige 8:27 nämlich.",
    "Wie Hebräer 11:1 sagt.",
  ];

  for (const satz of withUmlaut) {
    it(`findet „${satz.trim()}“ in beiden Formen`, () => {
      const nfc = satz.normalize("NFC");
      const nfd = satz.normalize("NFD");
      expect(nfc, "die beiden Formen sind wirklich verschieden").not.toBe(nfd);
      expect(findMentions(nfc), "NFC").toHaveLength(1);
      expect(findMentions(nfd), "NFD").toHaveLength(1);
    });
  }

  it("liefert für beide Formen dieselbe Stelle", () => {
    const [nfc] = findMentions("Siehe Matthäus 24:14 dazu.".normalize("NFC"));
    const [nfd] = findMentions("Siehe Matthäus 24:14 dazu.".normalize("NFD"));
    expect(nfd.book.number).toBe(nfc.book.number);
    expect(nfd.chapter).toBe(nfc.chapter);
    expect(nfd.startVerse).toBe(nfc.startVerse);
  });

  it("zeigt mit offset weiterhin auf den gefundenen Text", () => {
    const text = "Siehe Matthäus 24:14 dazu.".normalize("NFD");
    const [hit] = findMentions(text);
    expect(text.slice(hit.offset, hit.offset + hit.matchText.length)).toBe(hit.matchText);
  });

  it("Wiki-Links waren nie betroffen und bleiben es nicht", () => {
    expect(findMentions("Siehe [[Matthäus 24#14]] dazu.".normalize("NFD"))).toHaveLength(1);
  });

  it("erfindet nichts Neues — Bücher ohne Umlaut bleiben, wie sie waren", () => {
    expect(findMentions("Siehe 1. Mose 49:14 dazu.")).toHaveLength(1);
    expect(findMentions("Termin Mi 5, 6 Uhr")).toHaveLength(0);
  });
});
