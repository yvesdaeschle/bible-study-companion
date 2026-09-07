import { describe, it, expect } from "vitest";
import { findMentions, mentionCoversVerse, mentionKeys, verseKey } from "./mentionScanner";
import { BIBLE_BOOKS } from "../data/bibleBooks";

const buch = (nr: number) => BIBLE_BOOKS[nr - 1];

describe("Wiki-Links", () => {
  it("findet die Hauptkonvention des Vaults", () => {
    const [treffer] = findMentions("Wie in [[1. Mose 49#14]] zu lesen ist.");
    expect(treffer.book.number).toBe(1);
    expect(treffer.chapter).toBe(49);
    expect(treffer.startVerse).toBe(14);
    expect(treffer.endVerse).toBe(14);
    expect(treffer.form).toBe("wikilink");
  });

  it("findet Links mit Alias", () => {
    const [treffer] = findMentions("siehe [[Richter 5#15|15]]");
    expect(treffer.book.number).toBe(7);
    expect(treffer.startVerse).toBe(15);
  });

  it("findet Bereiche", () => {
    const [treffer] = findMentions("[[1. Mose 49#14-15]]");
    expect(treffer.startVerse).toBe(14);
    expect(treffer.endVerse).toBe(15);
  });

  it("findet Links mit Kurznamen", () => {
    const [treffer] = findMentions("[[1Mo 49:14]]");
    expect(treffer.book.number).toBe(1);
    expect(treffer.startVerse).toBe(14);
  });

  it("übergeht Kapitel-Links ohne Vers", () => {
    // "[[1. Mose 49]]" benennt ein Kapitel; sonst wäre es bei jedem Vers dabei.
    expect(findMentions("[[1. Mose 49]] und [[1. Mose]]")).toEqual([]);
  });

  it("übergeht Links auf gewöhnliche Notizen", () => {
    expect(findMentions("[[Issachar war bereit]] und [[Sterbebettprophezeiung]]")).toEqual([]);
  });

  it("findet mehrere Links in einer Zeile", () => {
    const treffer = findMentions("[[2. Samuel 2#4]] und [[1. Chronika 12#32]]");
    expect(treffer).toHaveLength(2);
    expect(treffer[0].book.number).toBe(10);
    expect(treffer[1].book.number).toBe(13);
  });
});

describe("Fliesstext", () => {
  it("findet Kurznamen mit Doppelpunkt", () => {
    const [treffer] = findMentions("Vergleiche 1Mo 49:14 dazu.");
    expect(treffer.book.number).toBe(1);
    expect(treffer.startVerse).toBe(14);
    expect(treffer.form).toBe("plain");
  });

  it("findet volle Namen", () => {
    const [treffer] = findMentions("In 1. Mose 49:14 steht es.");
    expect(treffer.book.number).toBe(1);
    expect(treffer.matchText).toContain("1. Mose 49:14");
  });

  it("findet Bereiche", () => {
    const [treffer] = findMentions("1Mo 49:14-15 zeigt es.");
    expect(treffer.endVerse).toBe(15);
  });

  it("findet die deutsche Kommaform", () => {
    const [treffer] = findMentions("Siehe 1. Mose 49,14 dazu.");
    expect(treffer.startVerse).toBe(14);
  });

  it("übergeht Buchnamen ohne Stellenangabe", () => {
    expect(findMentions("Das Buch 1. Mose erzählt viel.")).toEqual([]);
    expect(findMentions("Matthäus schrieb sein Evangelium.")).toEqual([]);
  });

  it("verwechselt Uhrzeiten und Zahlen nicht mit Bibelstellen", () => {
    expect(findMentions("Um 14:30 Uhr, Verhältnis 3:1, Seite 22:5.")).toEqual([]);
  });

  it("zählt eine Stelle im Wiki-Link nicht doppelt", () => {
    // Der Fliesstext-Ausdruck darf nicht in den Link hineinfassen.
    const treffer = findMentions("[[1. Mose 49#14]]");
    expect(treffer).toHaveLength(1);
    expect(treffer[0].form).toBe("wikilink");
  });
});

describe("Zeilennummern und Reihenfolge", () => {
  const DOKUMENT = `Erste Zeile ohne Stelle.

Hier steht [[1. Mose 49#14]] mitten im Text.

Und weiter unten noch 1Mo 49:15 als Fliesstext.
`;

  it("meldet die richtige Zeile", () => {
    const treffer = findMentions(DOKUMENT);
    expect(treffer[0].line).toBe(3);
    expect(treffer[1].line).toBe(5);
  });

  it("liefert in Lesereihenfolge", () => {
    const treffer = findMentions(DOKUMENT);
    expect(treffer.map((t) => t.offset)).toEqual([...treffer.map((t) => t.offset)].sort((a, b) => a - b));
  });

  it("zeigt mit offset auf den Treffer", () => {
    for (const treffer of findMentions(DOKUMENT)) {
      expect(DOKUMENT.slice(treffer.offset, treffer.offset + treffer.matchText.length)).toBe(
        treffer.matchText,
      );
    }
  });
});

describe("Zuordnung zu einem Vers", () => {
  const [bereich] = findMentions("[[1. Mose 49#14-15]]");

  it("deckt jeden Vers des Bereichs ab", () => {
    expect(mentionCoversVerse(bereich, buch(1), 49, 14)).toBe(true);
    expect(mentionCoversVerse(bereich, buch(1), 49, 15)).toBe(true);
  });

  it("deckt Verse daneben nicht ab", () => {
    expect(mentionCoversVerse(bereich, buch(1), 49, 13)).toBe(false);
    expect(mentionCoversVerse(bereich, buch(1), 49, 16)).toBe(false);
  });

  it("unterscheidet Kapitel und Buch", () => {
    expect(mentionCoversVerse(bereich, buch(1), 48, 14)).toBe(false);
    expect(mentionCoversVerse(bereich, buch(2), 49, 14)).toBe(false);
  });

  it("erzeugt für jeden abgedeckten Vers einen Schlüssel", () => {
    expect(mentionKeys(bereich)).toEqual(["1. Mose 49:14", "1. Mose 49:15"]);
  });

  it("baut Schlüssel einheitlich", () => {
    expect(verseKey(buch(40), 24, 14)).toBe("Matthäus 24:14");
  });
});

describe("Auszüge aus dem echten Vault", () => {
  it("findet die Stellen aus „Issachar war bereit…“", () => {
    const text =
      'Issachar, der sechste Sohn Jakobs, wurde in der [[Sterbebettprophezeiung]] ^[um 1711 v.u.Z.] als "ein Esel mit starken Knochen" ([[1. Mose 49#14]]) bezeichnet.';
    const treffer = findMentions(text);
    expect(treffer).toHaveLength(1);
    expect(treffer[0].startVerse).toBe(14);
  });

  it("findet die Stellen aus „Der Stamm Issachar…“", () => {
    const text =
      "David von den älteren Männern von Juda zum König gesalbt ([[2. Samuel 2#4]]). Zur selben Zeit wurde Isch-Boscheth König ([[2. Samuel 2#10]]).";
    const treffer = findMentions(text);
    expect(treffer.map((t) => t.startVerse)).toEqual([4, 10]);
  });

  it("lässt eine Fussnote in eckigen Klammern unberührt", () => {
    expect(findMentions("^[um 1711 v.u.Z.]")).toEqual([]);
  });

  it("verträgt ein leeres Dokument", () => {
    expect(findMentions("")).toEqual([]);
  });
});
