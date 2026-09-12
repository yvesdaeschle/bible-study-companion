import { describe, it, expect } from "vitest";
import { mergeSettings, DEFAULT_SETTINGS, normalizeFolder, bereinigePfad } from "../../src/core/settings";
import { chapterPath, isInsideBibleFolder } from "../../src/core/pathResolver";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";

describe("Vorgabewerte", () => {
  it("entsprechen den vereinbarten Pfaden", () => {
    expect(DEFAULT_SETTINGS.bibleFolder).toBe("Resources/Bibel");
    expect(DEFAULT_SETTINGS.studyNotesFolder).toBe("Notes/Bibelstudium");
    expect(DEFAULT_SETTINGS.mediaIndexPath).toBe("Resources/Bibel/Medien/medien-index.md");
    expect(DEFAULT_SETTINGS.language).toBe("de");
    expect(DEFAULT_SETTINGS.defaultOpenLocation).toBe("right");
    expect(DEFAULT_SETTINGS.noteTitleMaxLength).toBe(60);
    expect(DEFAULT_SETTINGS.openLinksInBibleView).toBe(true);
  });
});

describe("mergeSettings", () => {
  it("liefert bei fehlender Konfiguration die Vorgaben", () => {
    expect(mergeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(mergeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(mergeSettings({})).toEqual(DEFAULT_SETTINGS);
  });

  it("übernimmt gültige Werte", () => {
    const ergebnis = mergeSettings({
      language: "en",
      bibleFolder: "Bibel",
      studyNotesFolder: "Studium",
      mediaIndexPath: "Medien/index.md",
      defaultOpenLocation: "tab",
      noteTitleMaxLength: 40,
    });
    expect(ergebnis.language).toBe("en");
    expect(ergebnis.bibleFolder).toBe("Bibel");
    expect(ergebnis.defaultOpenLocation).toBe("tab");
    expect(ergebnis.noteTitleMaxLength).toBe(40);
  });

  it("ergänzt fehlende Felder einer älteren Konfiguration", () => {
    // Nach einem Update darf eine alte Konfiguration keine Lücke hinterlassen.
    const previous = { bibleFolder: "Bibel" };
    const ergebnis = mergeSettings(previous);
    expect(ergebnis.bibleFolder).toBe("Bibel");
    expect(ergebnis.studyNotesFolder).toBe(DEFAULT_SETTINGS.studyNotesFolder);
    expect(Object.keys(ergebnis).sort()).toEqual(Object.keys(DEFAULT_SETTINGS).sort());
  });

  it("verwirft eine unbekannte Sprache", () => {
    expect(mergeSettings({ language: "kl" }).language).toBe("de");
    expect(mergeSettings({ language: 42 }).language).toBe("de");
  });

  it("verwirft einen unbekannten Öffnungsort", () => {
    expect(mergeSettings({ defaultOpenLocation: "oben" }).defaultOpenLocation).toBe("right");
  });

  it("hält die Titellänge in sinnvollen Grenzen", () => {
    expect(mergeSettings({ noteTitleMaxLength: 0 }).noteTitleMaxLength).toBe(60);
    expect(mergeSettings({ noteTitleMaxLength: -5 }).noteTitleMaxLength).toBe(60);
    expect(mergeSettings({ noteTitleMaxLength: 9999 }).noteTitleMaxLength).toBe(60);
    expect(mergeSettings({ noteTitleMaxLength: "viele" }).noteTitleMaxLength).toBe(60);
    expect(mergeSettings({ noteTitleMaxLength: NaN }).noteTitleMaxLength).toBe(60);
    expect(mergeSettings({ noteTitleMaxLength: 45.7 }).noteTitleMaxLength).toBe(45);
    expect(mergeSettings({ noteTitleMaxLength: 10 }).noteTitleMaxLength).toBe(10);
    expect(mergeSettings({ noteTitleMaxLength: 200 }).noteTitleMaxLength).toBe(200);
  });

  it("räumt Schrägstriche und Leerraum aus Ordnerangaben", () => {
    expect(mergeSettings({ bibleFolder: "  /Resources/Bibel/  " }).bibleFolder).toBe(
      "Resources/Bibel",
    );
    expect(mergeSettings({ studyNotesFolder: "Notes/Bibelstudium///" }).studyNotesFolder).toBe(
      "Notes/Bibelstudium",
    );
  });

  it("behält bei der Medien-Datei die Endung", () => {
    expect(mergeSettings({ mediaIndexPath: "/Medien/index.md" }).mediaIndexPath).toBe(
      "Medien/index.md",
    );
  });

  it("fällt bei leeren Zeichenketten auf die Vorgabe zurück", () => {
    expect(mergeSettings({ bibleFolder: "" }).bibleFolder).toBe(DEFAULT_SETTINGS.bibleFolder);
    expect(mergeSettings({ bibleFolder: "   " }).bibleFolder).toBe(DEFAULT_SETTINGS.bibleFolder);
    expect(mergeSettings({ bibleFolder: "///" }).bibleFolder).toBe(DEFAULT_SETTINGS.bibleFolder);
  });

  it("überlebt völlig unsinnige Eingaben", () => {
    expect(mergeSettings("kaputt")).toEqual(DEFAULT_SETTINGS);
    expect(mergeSettings(123)).toEqual(DEFAULT_SETTINGS);
    expect(mergeSettings({ bibleFolder: { tief: true } })).toEqual(DEFAULT_SETTINGS);
  });

  it("verändert die Vorgaben nicht", () => {
    const before = JSON.stringify(DEFAULT_SETTINGS);
    mergeSettings({ bibleFolder: "Anders" });
    expect(JSON.stringify(DEFAULT_SETTINGS)).toBe(before);
  });
});

describe("excludedFolders", () => {
  it("ist vorgabemässig leer", () => {
    expect(mergeSettings(undefined).excludedFolders).toEqual([]);
  });

  it("fehlt es in einer älteren Konfiguration, kommt eine leere Liste", () => {
    expect(mergeSettings({ bibleFolder: "X" }).excludedFolders).toEqual([]);
  });

  it("räumt Leerraum und Schrägstriche auf", () => {
    expect(mergeSettings({ excludedFolders: ["  /_Archive/ ", "Vorlagen"] }).excludedFolders).toEqual([
      "_Archive",
      "Vorlagen",
    ]);
  });

  it("wirft leere Zeilen weg", () => {
    expect(mergeSettings({ excludedFolders: ["", "   ", "Notes"] }).excludedFolders).toEqual(["Notes"]);
  });

  it("ignoriert Unsinn statt ihn durchzureichen", () => {
    expect(mergeSettings({ excludedFolders: "kein Array" }).excludedFolders).toEqual([]);
    expect(mergeSettings({ excludedFolders: [1, null, "Notes"] }).excludedFolders).toEqual(["Notes"]);
  });
});

/*
 * Dieselbe Regel für das Eingabefeld.
 *
 * `SettingsTab.pfadFeld` schrieb `value` raw in die Einstellungen und liess erst
 * den nächsten Start bereinigen. Bis dahin arbeitete die Ansicht mit dem, was
 * dastand: ein hineinkopiertes „/Resources/Bibel" oder ein Leerzeichen am Ende
 * machte jeden Kapitelpfad unbrauchbar, `isInsideBibleFolder` fiel gleich mit
 * um — und ein Neustart from Obsidian reparierte es lautlos.
 */
describe("bereinigeOrdner und bereinigePfad — die Regel, die auch das Feld benutzt", () => {
  it("nimmt einen führenden Schrägstrich weg", () => {
    expect(normalizeFolder("/Resources/Bibel", "V")).toBe("Resources/Bibel");
  });

  it("nimmt Leerraum an beiden Enden weg", () => {
    expect(normalizeFolder("  Resources/Bibel  ", "V")).toBe("Resources/Bibel");
  });

  it("nimmt einen abschliessenden Schrägstrich weg", () => {
    expect(normalizeFolder("Resources/Bibel/", "V")).toBe("Resources/Bibel");
  });

  it("fällt bei leerer Eingabe auf die Vorgabe zurück", () => {
    expect(normalizeFolder("   ", "Resources/Bibel")).toBe("Resources/Bibel");
    expect(normalizeFolder("///", "Resources/Bibel")).toBe("Resources/Bibel");
  });

  it("lässt bei einer Datei die Endung stehen", () => {
    expect(bereinigePfad("/Resources/Bibel/Medien/medien-index.md", "V")).toBe(
      "Resources/Bibel/Medien/medien-index.md",
    );
  });

  it("liefert für jeden bereinigten Wert einen brauchbaren Kapitelpfad", () => {
    for (const raw of ["/Resources/Bibel", " Resources/Bibel", "Resources/Bibel "]) {
      const clean = normalizeFolder(raw, DEFAULT_SETTINGS.bibleFolder);
      expect(chapterPath(BIBLE_BOOKS[0], 49, clean), raw).toBe(
        "Resources/Bibel/01 1. Mose/1. Mose 49.md",
      );
      expect(
        isInsideBibleFolder("Resources/Bibel/01 1. Mose/1. Mose 49.md", clean),
        raw,
      ).toBe(true);
    }
  });
});
