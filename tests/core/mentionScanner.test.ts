import { describe, it, expect } from "vitest";
import {
  findMentions,
  linkZiel,
  mentionCoversVerse,
  mentionKeys,
  verseKey,
} from "../../src/core/mentionScanner";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";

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

describe("Fundstellen im Frontmatter", () => {
  const notiz = [
    "---",
    'verse: "[[1. Mose 49#14|1Mo 49:14]]"',
    'siehe: "[[Matthäus 24#14]]"',
    "---",
    "",
    "Im Rumpf steht 1. Mose 49:15.",
    "",
  ].join("\n");

  it("findet sie normalerweise mit", () => {
    const alle = findMentions(notiz);
    expect(alle.map((m) => `${m.book.shortName} ${m.chapter}:${m.startVerse}`)).toEqual([
      "1Mo 49:14",
      "Mt 24:14",
      "1Mo 49:15",
    ]);
  });

  it("übergeht sie mit skipFrontmatter", () => {
    const nurRumpf = findMentions(notiz, { skipFrontmatter: true });
    expect(nurRumpf.map((m) => `${m.book.shortName} ${m.chapter}:${m.startVerse}`)).toEqual([
      "1Mo 49:15",
    ]);
  });

  it("lässt die Positionen absolut, damit der Auszug stimmt", () => {
    const [treffer] = findMentions(notiz, { skipFrontmatter: true });
    expect(notiz.slice(treffer.offset, treffer.offset + treffer.matchText.length)).toBe(
      treffer.matchText,
    );
  });

  it("stört sich nicht an einer Datei ganz ohne Frontmatter", () => {
    const ohne = "Nur Text mit 1. Mose 49:14 darin.";
    expect(findMentions(ohne, { skipFrontmatter: true })).toHaveLength(1);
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
    const treffer = findMentions("Siehe Mi 5:6, Mal 3:10 und Da 2:44.");
    expect(treffer.map((m) => `${m.book.shortName} ${m.chapter}:${m.startVerse}`)).toEqual([
      "Mi 5:6",
      "Mal 3:10",
      "Da 2:44",
    ]);
  });

  it("lässt ausgeschriebene Namen mit Komma unangetastet", () => {
    const treffer = findMentions("Micha 5, 6 und Maleachi 3, 10 und Daniel 2, 44");
    expect(treffer.map((m) => `${m.book.shortName} ${m.chapter}:${m.startVerse}`)).toEqual([
      "Mi 5:6",
      "Mal 3:10",
      "Da 2:44",
    ]);
  });

  it("greift nicht in Wiki-Links ein — dort ist die Absicht eindeutig", () => {
    const treffer = findMentions("[[Mi 5#6]]");
    expect(treffer).toHaveLength(1);
    expect(treffer[0].form).toBe("wikilink");
  });
});

describe("Ein Treffer bleibt in seiner Zeile", () => {
  it("verschmilzt zwei Listenpunkte nicht zu einem Bereich", () => {
    const notiz = "- Jes 40:8\n\n- 12 Punkte\n";
    const [treffer] = findMentions(notiz);
    expect(treffer.matchText).toBe("Jes 40:8");
    expect(treffer.startVerse).toBe(8);
    expect(treffer.endVerse).toBe(8);
    expect(mentionKeys(treffer)).toEqual(["Jesaja 40:8"]);
  });

  it("nimmt den Aufzählungsstrich der nächsten Zeile nicht mit", () => {
    const notiz = "\t- Jes 40:8\n\n- 2Ti 3:16, 17\n";
    const treffer = findMentions(notiz);
    expect(treffer.map((m) => m.matchText)).toEqual(["Jes 40:8", "2Ti 3:16"]);
  });

  it("liest im Fliesstext keinen Bereich mit Komma", () => {
    // Bewusst so: "Jes 40:8, 12 Punkte" wäre sonst wieder Jesaja 40:8-12.
    // Der Anfangsvers wird gefunden, der Folgevers nicht — das ist der Preis
    // dafür, dass eine Aufzählung keine Verse erfindet. In Wiki-Links und im
    // Eingabefeld gilt die Kommaform weiterhin.
    const [treffer] = findMentions("Siehe 2Ti 3:16, 17 dazu.");
    expect(treffer.startVerse).toBe(16);
    expect(treffer.endVerse).toBe(16);
  });

  it("findet einen Bereich weiterhin, wenn er in einer Zeile steht", () => {
    const [treffer] = findMentions("Siehe Jes 40:8-11 dazu.");
    expect(treffer.startVerse).toBe(8);
    expect(treffer.endVerse).toBe(11);
  });

  it("lässt sich von einem Zeilenumbruch zwischen Buch und Kapitel nicht täuschen", () => {
    expect(findMentions("Jesaja\n40:8")).toEqual([]);
  });

  it("hält den Treffer so kurz, dass der Auszug ihn zeigen kann", () => {
    const notiz = "Absatz eins mit Jes 40:8\n\nAbsatz zwei.";
    const [treffer] = findMentions(notiz);
    expect(treffer.matchText).not.toContain("\n");
  });
});

/**
 * Der Aufwand wächst mit der Zahl der Fundstellen — nicht mit ihrem Quadrat.
 *
 * Vorher zählte jede Fundstelle die Zeilenumbrüche von vorn, und jeder
 * Fliesstext-Treffer lief über alle bisherigen Wiki-Links. Gemessen:
 * 1000 Fundstellen 50 ms, 2000 172 ms, 4000 842 ms, 8000 2757 ms. Da
 * `indiziereIn` innerhalb einer Datei nicht nachgibt, stand die Oberfläche
 * genau so lange still — und nach jedem Speichern erneut.
 */
describe("findMentions — Aufwand", () => {
  function grosseDatei(anzahl: number): string {
    const zeilen: string[] = [];
    for (let i = 0; i < anzahl; i++) {
      zeilen.push(`Absatz ${i}: siehe 1Mo 49:14 und [[Matthäus 24#14]] dazu.\n`);
    }
    return zeilen.join("\n");
  }

  /*
   * Eine absolute Schranke, kein Wachstumsverhältnis — und eine statt zweier.
   *
   * Hier standen zwei Wächter, und mit dem zur Probe wieder eingebauten
   * Quadrat hielt keiner von beiden:
   *
   *   „weit unterhalb einer Sekunde" (< 500 ms)   lief in 267 ms durch. Grün.
   *   „wächst nicht überproportional"             war in zwei von sechs Läufen
   *                                               grün.
   *
   * Beim zweiten lag es an der Untergrenze, die ihn gegen Rauschen schützen
   * sollte: `Math.max(20, klein) * 12` hebt bei einer schnellen Kleinmessung
   * die Schranke auf 240 ms, während die gesunde Fassung 6–9 ms braucht. Die
   * Schranke stand damit beim Dreissigfachen des Gesunden und mitten im
   * Streubereich des Fehlers. Ein Wächter, der würfelt, beruhigt nur.
   *
   * Gemessen an derselben Datei (4000 Absätze, 8000 Fundstellen):
   *
   *     gesund            6–9 ms
   *     mit dem Quadrat   254–491 ms
   *
   * Eine feste Grenze bei 60 ms hat Faktor 7 gegen Rauschen und Faktor 4 gegen
   * den Fehler. Dieselbe Bauart wie der Wächter über `extractSnippet`, der aus
   * demselben Grund trägt.
   */
  it("braucht für 8000 Fundstellen keine 60 ms", () => {
    findMentions(grosseDatei(500)); // warmlaufen, damit der Ausdruck übersetzt ist

    const text = grosseDatei(4000);
    const begonnen = performance.now();
    const funde = findMentions(text);
    const gebraucht = performance.now() - begonnen;

    expect(funde.length).toBe(8000);
    expect(
      gebraucht,
      `${funde.length} Fundstellen in ${gebraucht.toFixed(0)} ms`,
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
 * Nach dem Rendern ist von `[[1. Mose 1#1-3]]` nur ein `<a>` übrig.
 *
 * Der Studienbereich erkennt es an seinem Ziel wieder — genau dem, was
 * Obsidian in `data-href` schreibt.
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
 * Zerlegte Umlaute im Fliesstext.
 *
 * Der Ausdruck läuft gegen den rohen Dateiinhalt, und unter macOS kommt ein
 * Umlaut je nach Quelle als ein Zeichen oder als Buchstabe plus kombinierendes
 * Trema an. Wiki-Links waren nie betroffen — die gehen durch `parseReference`
 * und damit durch `normalizeBookKey`. Der Fliesstext schon: betroffen sind
 * Matthäus, Römer, Sprüche, 1./2. Könige und Hebräer.
 */
describe("findMentions — beide Unicode-Schreibweisen", () => {
  const mitUmlaut = [
    "Siehe Matthäus 24:14 dazu.",
    "Vergleiche Römer 8:28 damit.",
    "In Sprüche 4:18 steht es.",
    "Nach 1. Könige 8:27 nämlich.",
    "Wie Hebräer 11:1 sagt.",
  ];

  for (const satz of mitUmlaut) {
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
    const [fund] = findMentions(text);
    expect(text.slice(fund.offset, fund.offset + fund.matchText.length)).toBe(fund.matchText);
  });

  it("Wiki-Links waren nie betroffen und bleiben es nicht", () => {
    expect(findMentions("Siehe [[Matthäus 24#14]] dazu.".normalize("NFD"))).toHaveLength(1);
  });

  it("erfindet nichts Neues — Bücher ohne Umlaut bleiben, wie sie waren", () => {
    expect(findMentions("Siehe 1. Mose 49:14 dazu.")).toHaveLength(1);
    expect(findMentions("Termin Mi 5, 6 Uhr")).toHaveLength(0);
  });
});
