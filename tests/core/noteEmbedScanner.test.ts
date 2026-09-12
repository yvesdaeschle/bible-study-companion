import { describe, it, expect } from "vitest";
import { findNoteEmbeds } from "../../src/core/noteEmbedScanner";

describe("findNoteEmbeds", () => {
  it("findet ein eingebettetes Bild", () => {
    expect(findNoteEmbeds("Text\n![[Gebiet Issachar.png]]\nmehr")).toEqual([
      { target: "Gebiet Issachar.png" },
    ]);
  });

  it("findet mehrere Einbettungen", () => {
    const match = findNoteEmbeds("![[a.png]] und ![[b.mp3]] und ![[c.pdf]]");
    expect(match.map((t) => t.target)).toEqual(["a.png", "b.mp3", "c.pdf"]);
  });

  it("übergeht gewöhnliche Verweise ohne Ausrufezeichen", () => {
    expect(findNoteEmbeds("[[Gebiet Issachar.png]]")).toEqual([]);
  });

  it("übergeht eingebettete Notizen", () => {
    // Eine transkludierte Notiz ist kein Medium.
    expect(findNoteEmbeds("![[1. Mose 49#14-15]]")).toEqual([]);
    expect(findNoteEmbeds("![[Andere Notiz]]")).toEqual([]);
  });

  it("liest einen Alias mit", () => {
    expect(findNoteEmbeds("![[bild.png|Beschriftung]]")).toEqual([
      { target: "bild.png", alias: "Beschriftung" },
    ]);
  });

  it("deutet eine Zahl hinter dem Strich als Breite, nicht als Alias", () => {
    // "![[Gebiet Issachar.png|400]]" appears exactly like this in the vault.
    expect(findNoteEmbeds("![[Gebiet Issachar.png|400]]")).toEqual([
      { target: "Gebiet Issachar.png" },
    ]);
  });

  it("verträgt Pfade mit Ordnern", () => {
    expect(findNoteEmbeds("![[Resources/Files/bild.png]]")[0].target).toBe(
      "Resources/Files/bild.png",
    );
  });

  it("verträgt einen leeren Text", () => {
    expect(findNoteEmbeds("")).toEqual([]);
  });

  it("lässt sich von eckigen Klammern im Text nicht stören", () => {
    expect(findNoteEmbeds("Fussnote ^[Anmerkung] und ![[bild.png]]")).toEqual([
      { target: "bild.png" },
    ]);
  });
});
