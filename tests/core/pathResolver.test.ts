import { describe, it, expect } from "vitest";
import {
  chapterPath,
  chapterFileName,
  bookOverviewPath,
  normalizePath,
  pathVariants,
  isInsideBibleFolder,
  DEFAULT_BIBLE_FOLDER,
  isInsideExcludedFolder,
  obersterOrdner,
  ueberdeckenderOrdner,
} from "../../src/core/pathResolver";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";

const buch = (nummer: number) => BIBLE_BOOKS[nummer - 1];

describe("chapterFileName", () => {
  it("hängt bei mehrkapitligen Büchern die Kapitelnummer an", () => {
    expect(chapterFileName(buch(1), 49)).toBe("1. Mose 49.md");
    expect(chapterFileName(buch(40), 24)).toBe("Matthäus 24.md");
    expect(chapterFileName(buch(19), 150)).toBe("Psalm 150.md");
  });

  it("lässt sie bei Einkapitel-Büchern weg", () => {
    // Im Vault liegt "Obadja.md", nicht "Obadja 1.md" — ohne diesen Sonderfall
    // sind fünf Bücher schlicht nicht auffindbar.
    expect(chapterFileName(buch(31), 1)).toBe("Obadja.md");
    expect(chapterFileName(buch(57), 1)).toBe("Philemon.md");
    expect(chapterFileName(buch(63), 1)).toBe("2. Johannes.md");
    expect(chapterFileName(buch(64), 1)).toBe("3. Johannes.md");
    expect(chapterFileName(buch(65), 1)).toBe("Judas.md");
  });

  it("betrifft genau diese fünf Bücher", () => {
    const einkapitlig = BIBLE_BOOKS.filter((b) => b.chapters === 1).map((b) => b.number);
    expect(einkapitlig).toEqual([31, 57, 63, 64, 65]);
  });

  it("wehrt Kapitel ausserhalb des Buches ab", () => {
    expect(() => chapterFileName(buch(1), 51)).toThrow(RangeError);
    expect(() => chapterFileName(buch(1), 0)).toThrow(RangeError);
    expect(() => chapterFileName(buch(31), 2)).toThrow(RangeError);
    expect(() => chapterFileName(buch(1), 1.5)).toThrow(RangeError);
  });

  it("nennt in der Fehlermeldung Buch und Kapitelzahl", () => {
    expect(() => chapterFileName(buch(31), 2)).toThrow(/Obadja hat 1 Kapitel/);
  });
});

describe("chapterPath", () => {
  it("setzt Ordner, Buchordner und Datei zusammen", () => {
    expect(chapterPath(buch(1), 49)).toBe("Resources/Bibel/01 1. Mose/1. Mose 49.md");
    expect(chapterPath(buch(40), 24)).toBe("Resources/Bibel/40 Matthäus/Matthäus 24.md");
  });

  it("benutzt den Sonderfall auch im vollen Pfad", () => {
    expect(chapterPath(buch(31), 1)).toBe("Resources/Bibel/31 Obadja/Obadja.md");
    expect(chapterPath(buch(57), 1)).toBe("Resources/Bibel/57 Philemon/Philemon.md");
  });

  it("nimmt einen abweichenden Bibelordner an", () => {
    expect(chapterPath(buch(1), 1, "Bibel")).toBe("Bibel/01 1. Mose/1. Mose 1.md");
  });

  it("verträgt einen Schrägstrich am Ende des Ordners", () => {
    expect(chapterPath(buch(1), 1, "Resources/Bibel/")).toBe(chapterPath(buch(1), 1));
    expect(chapterPath(buch(1), 1, "Resources/Bibel///")).toBe(chapterPath(buch(1), 1));
  });

  it("liefert Pfade in NFC", () => {
    const pfad = chapterPath(buch(11), 8);
    expect(pfad).toBe(pfad.normalize("NFC"));
    expect(pfad).toContain("1. Könige");
  });

  it("erzeugt für alle 66 Bücher einen Pfad", () => {
    const fehler: string[] = [];
    for (const b of BIBLE_BOOKS) {
      try {
        const pfad = chapterPath(b, 1);
        if (!pfad.endsWith(".md")) fehler.push(`${b.name}: ${pfad}`);
      } catch (e) {
        fehler.push(`${b.name}: ${String(e)}`);
      }
    }
    expect(fehler).toEqual([]);
  });
});

describe("bookOverviewPath", () => {
  it("zeigt auf die Buchübersicht im Buchordner", () => {
    expect(bookOverviewPath(buch(1))).toBe("Resources/Bibel/01 1. Mose/1. Mose.md");
  });

  it("gleicht bei Einkapitel-Büchern der Kapiteldatei", () => {
    // Dort sind Übersicht und einziges Kapitel dieselbe Datei.
    expect(bookOverviewPath(buch(31))).toBe(chapterPath(buch(31), 1));
  });
});

describe("Unicode-Normalisierung", () => {
  const nfc = "Resources/Bibel/11 1. Könige/1. Könige 8.md".normalize("NFC");
  const nfd = nfc.normalize("NFD");

  it("unterscheidet die beiden Schreibweisen tatsächlich", () => {
    // Belegt, dass der Test etwas prüft: die Rohstrings sind ungleich.
    expect(nfc).not.toBe(nfd);
    expect(nfc.length).toBeLessThan(nfd.length);
  });

  it("führt beide auf dieselbe Form zurück", () => {
    expect(normalizePath(nfd)).toBe(normalizePath(nfc));
  });

  it("bietet beide Schreibweisen zum Nachschlagen an", () => {
    const varianten = pathVariants(nfc);
    expect(varianten).toHaveLength(2);
    expect(varianten).toContain(nfc);
    expect(varianten).toContain(nfd);
  });

  it("gibt bei Pfaden ohne Umlaut nur eine Variante zurück", () => {
    const ohne = "Resources/Bibel/01 1. Mose/1. Mose 1.md";
    expect(pathVariants(ohne)).toEqual([ohne]);
  });

  it("liefert für jedes Umlaut-Buch beide Varianten", () => {
    const mitUmlaut = BIBLE_BOOKS.filter((b) => /[äöüÄÖÜ]/.test(b.name));
    expect(mitUmlaut.length).toBeGreaterThan(0);
    for (const b of mitUmlaut) {
      expect(pathVariants(chapterPath(b, 1))).toHaveLength(2);
    }
  });
});

describe("isInsideBibleFolder", () => {
  it("erkennt Bibeldateien", () => {
    expect(isInsideBibleFolder("Resources/Bibel/01 1. Mose/1. Mose 1.md")).toBe(true);
  });

  it("erkennt gewöhnliche Notizen als nicht dazugehörig", () => {
    expect(isInsideBibleFolder("Notes/Issachar war bereit.md")).toBe(false);
    expect(isInsideBibleFolder("Resources/Files/bild.png")).toBe(false);
  });

  it("lässt sich von ähnlichen Präfixen nicht täuschen", () => {
    expect(isInsideBibleFolder("Resources/Bibelstudium/x.md")).toBe(false);
    expect(isInsideBibleFolder(DEFAULT_BIBLE_FOLDER)).toBe(false);
  });

  it("greift auch bei NFD-Pfaden", () => {
    const nfd = "Resources/Bibel/11 1. Könige/1. Könige 8.md".normalize("NFD");
    expect(isInsideBibleFolder(nfd)).toBe(true);
  });
});

describe("isInsideExcludedFolder", () => {
  it("trifft die Datei im Ordner selbst", () => {
    expect(isInsideExcludedFolder("_Archive/alt.md", ["_Archive"])).toBe(true);
  });

  it("trifft beliebig tief darunter", () => {
    expect(isInsideExcludedFolder("_Archive/OneNote/2022/x.md", ["_Archive"])).toBe(true);
  });

  it("lässt alles ausserhalb in Ruhe", () => {
    expect(isInsideExcludedFolder("Notes/x.md", ["_Archive"])).toBe(false);
  });

  it("vergleicht ordnerweise, nicht als Zeichenkettenanfang", () => {
    // "_Archiv" darf "_Archivierung" nicht mitnehmen.
    expect(isInsideExcludedFolder("_Archivierung/x.md", ["_Archiv"])).toBe(false);
  });

  it("prüft alle Einträge", () => {
    expect(isInsideExcludedFolder("Vorlagen/x.md", ["_Archive", "Vorlagen"])).toBe(true);
  });

  it("übergeht leere Einträge, statt den ganzen Vault auszuschliessen", () => {
    expect(isInsideExcludedFolder("Notes/x.md", ["", "   ", "/"])).toBe(false);
  });

  it("verträgt führende und abschliessende Schrägstriche", () => {
    expect(isInsideExcludedFolder("_Archive/x.md", ["/_Archive/"])).toBe(true);
  });

  it("findet auch Ordner mit Umlaut in zerlegter Schreibweise", () => {
    const nfd = "Archiv-Übung".normalize("NFD");
    expect(isInsideExcludedFolder(`${nfd}/x.md`, ["Archiv-Übung"])).toBe(true);
  });

  it("gibt bei leerer Liste immer false", () => {
    expect(isInsideExcludedFolder("egal.md", [])).toBe(false);
  });
});

describe("obersterOrdner", () => {
  it("liefert den ersten Pfadteil", () => {
    expect(obersterOrdner("_Archive/OneNoteImport/Notizen/a.md")).toBe("_Archive");
  });

  it("liefert null für eine Datei an der Wurzel", () => {
    expect(obersterOrdner("a.md")).toBe(null);
  });

  it("vereinheitlicht die Unicode-Schreibweise", () => {
    expect(obersterOrdner("Bücher/a.md".normalize("NFD"))).toBe("Bücher".normalize("NFC"));
  });
});

/*
 * Die Einstellung „Ordner von der Erwähnungssuche ausnehmen" ist die, die man
 * in einem gewachsenen Vault zuerst braucht — und ab Werk ist sie leer.
 * Nachgerechnet am echten Vault: von 9458 gefundenen Bibelstellen stammten
 * 9356 aus einem OneNote-Import, 102 aus dem laufenden Studium. Der
 * Studienbereich zeigte 99 % Rauschen, und nichts sagte, dass es dafür einen
 * Schalter gibt.
 */
describe("ueberdeckenderOrdner", () => {
  const ausArchiv = (n: number) =>
    Array.from({ length: n }, (_, i) => `_Archive/OneNoteImport/n${i}.md`);
  const ausNotizen = (n: number) => Array.from({ length: n }, (_, i) => `Notes/n${i}.md`);

  it("meldet den Ordner, der die Mehrheit stellt", () => {
    const treffer = ueberdeckenderOrdner([...ausArchiv(18), ...ausNotizen(2)]);
    expect(treffer).toEqual({ ordner: "_Archive", davon: 18, gesamt: 20 });
  });

  it("schweigt bei wenigen Fundstellen, auch wenn alle aus einem Ordner kommen", () => {
    expect(ueberdeckenderOrdner(ausArchiv(5))).toBe(null);
  });

  it("schweigt, wenn sich die Fundstellen verteilen", () => {
    expect(ueberdeckenderOrdner([...ausArchiv(10), ...ausNotizen(10)])).toBe(null);
  });

  it("nimmt den grössten, wenn mehrere Ordner beteiligt sind", () => {
    const treffer = ueberdeckenderOrdner([
      ...ausArchiv(15),
      ...ausNotizen(3),
      "Vorlagen/a.md",
      "Vorlagen/b.md",
    ]);
    expect(treffer?.ordner).toBe("_Archive");
    expect(treffer?.gesamt).toBe(20);
  });

  it("übergeht Dateien an der Wurzel, statt sie zu einem Ordner zu zählen", () => {
    expect(ueberdeckenderOrdner(Array.from({ length: 12 }, (_, i) => `n${i}.md`))).toBe(null);
  });
});
