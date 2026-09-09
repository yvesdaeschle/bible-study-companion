import { describe, it, expect } from "vitest";
import {
  findScriptureEmbeds,
  beruehrtAuswahl,
  alleinInDerZeile,
  zaunWechsel,
} from "../../src/core/embedScanner";

describe("findScriptureEmbeds", () => {
  it("findet einen Versbereich", () => {
    const funde = findScriptureEmbeds("Davor\n\n![[1. Mose 49#14-15]]\n\nDanach");
    expect(funde).toHaveLength(1);
    expect(funde[0].ref.book.shortName).toBe("1Mo");
    expect(funde[0].ref.startVerse).toBe(14);
    expect(funde[0].ref.endVerse).toBe(15);
  });

  it("liefert Positionen, die genau den Treffer umschliessen", () => {
    const text = "Text ![[Matthäus 24#14]] Text";
    const [fund] = findScriptureEmbeds(text);
    expect(text.slice(fund.from, fund.to)).toBe("![[Matthäus 24#14]]");
  });

  it("erkennt alle Schreibweisen", () => {
    const text = "![[1Mo 49:14-15]] ![[Genesis 49#14]] ![[Off 21#3, 4]]";
    expect(findScriptureEmbeds(text)).toHaveLength(3);
  });

  it("lässt ein gewöhnliches [[…]] in Ruhe", () => {
    expect(findScriptureEmbeds("[[1. Mose 49#14]]")).toEqual([]);
  });

  it("lässt eine Einbettung ohne Vers Obsidian", () => {
    expect(findScriptureEmbeds("![[1. Mose 49]]")).toEqual([]);
  });

  it("lässt Bilder und andere Notizen in Ruhe", () => {
    expect(findScriptureEmbeds("![[Gebiet Issachar.png|400]]")).toEqual([]);
    expect(findScriptureEmbeds("![[Meine Notiz#Abschnitt]]")).toEqual([]);
    expect(findScriptureEmbeds("![[Meine Notiz#^abc123]]")).toEqual([]);
  });

  it("findet mehrere in derselben Zeile in Lesereihenfolge", () => {
    const funde = findScriptureEmbeds("![[1Mo 1:1]] und ![[Off 21:3]]");
    expect(funde.map((f) => f.ref.book.shortName)).toEqual(["1Mo", "Off"]);
    expect(funde[0].from).toBeLessThan(funde[1].from);
  });

  it("läuft nicht über Zeilengrenzen", () => {
    expect(findScriptureEmbeds("![[1. Mose 49#14\n]]")).toEqual([]);
  });

  it("verträgt einen leeren Text", () => {
    expect(findScriptureEmbeds("")).toEqual([]);
  });
});

describe("beruehrtAuswahl", () => {
  it("erkennt den Cursor mittendrin", () => {
    expect(beruehrtAuswahl(10, 20, [{ from: 15, to: 15 }])).toBe(true);
  });

  it("erkennt den Cursor direkt davor und dahinter", () => {
    expect(beruehrtAuswahl(10, 20, [{ from: 10, to: 10 }])).toBe(true);
    expect(beruehrtAuswahl(10, 20, [{ from: 20, to: 20 }])).toBe(true);
  });

  it("lässt einen Cursor weiter weg gelten als unberührt", () => {
    expect(beruehrtAuswahl(10, 20, [{ from: 30, to: 30 }])).toBe(false);
    expect(beruehrtAuswahl(10, 20, [{ from: 0, to: 5 }])).toBe(false);
  });

  it("erkennt eine Auswahl, die den Bereich überspannt", () => {
    expect(beruehrtAuswahl(10, 20, [{ from: 0, to: 100 }])).toBe(true);
  });

  it("prüft alle Auswahlen", () => {
    expect(beruehrtAuswahl(10, 20, [{ from: 0, to: 1 }, { from: 12, to: 12 }])).toBe(true);
  });

  it("gibt ohne Auswahl false", () => {
    expect(beruehrtAuswahl(10, 20, [])).toBe(false);
  });
});

describe("alleinInDerZeile", () => {
  const nur = (zeile: string) => {
    const funde = findScriptureEmbeds(zeile);
    return funde.map((f) => alleinInDerZeile(zeile, f));
  };

  it("erkennt die Einbettung als einzigen Inhalt der Zeile", () => {
    expect(nur("![[1. Mose 49#14-15]]")).toEqual([true]);
  });

  it("stört sich nicht an Leerraum davor und dahinter", () => {
    expect(nur("   ![[1. Mose 49#14-15]]  ")).toEqual([true]);
  });

  it("erkennt eine Einbettung mitten im Absatz", () => {
    expect(nur("Siehe ![[1. Mose 49#14-15]] dazu.")).toEqual([false]);
  });

  it("erkennt Text nur davor oder nur dahinter", () => {
    expect(nur("Siehe ![[1. Mose 49#14-15]]")).toEqual([false]);
    expect(nur("![[1. Mose 49#14-15]] — dazu")).toEqual([false]);
  });

  it("gilt für keine von zwei Einbettungen in derselben Zeile", () => {
    expect(nur("![[1. Mose 49#14]] ![[Matthäus 24#14]]")).toEqual([false, false]);
  });
});

describe("zaunWechsel", () => {
  it("öffnet bei drei Backticks", () => {
    expect(zaunWechsel("```", null)).toBe("```");
  });

  it("öffnet auch mit Infozeile", () => {
    expect(zaunWechsel("```markdown", null)).toBe("```");
  });

  it("schliesst mit demselben Zeichen", () => {
    expect(zaunWechsel("```", "```")).toBe(null);
  });

  it("schliesst auch mit einem längeren Zaun", () => {
    expect(zaunWechsel("`````", "```")).toBe(null);
  });

  it("schliesst nicht mit einem kürzeren", () => {
    expect(zaunWechsel("```", "`````")).toBe("`````");
  });

  it("schliesst nicht mit dem anderen Zeichen", () => {
    expect(zaunWechsel("~~~", "```")).toBe("```");
  });

  it("schliesst nicht, wenn noch etwas auf der Zeile steht", () => {
    expect(zaunWechsel("``` und mehr", "```")).toBe("```");
  });

  it("lässt gewöhnliche Zeilen den Zustand unverändert", () => {
    expect(zaunWechsel("![[1. Mose 49#14-15]]", "```")).toBe("```");
    expect(zaunWechsel("![[1. Mose 49#14-15]]", null)).toBe(null);
  });

  it("erlaubt bis zu drei Leerzeichen Einrückung", () => {
    expect(zaunWechsel("   ```", null)).toBe("```");
    expect(zaunWechsel("    ```", null)).toBe(null);
  });

  it("nimmt eine Backtick-Infozeile mit Backtick nicht als Zaun", () => {
    expect(zaunWechsel("``` `nein`", null)).toBe(null);
  });
});

describe("findScriptureEmbeds — Codespannen in der Zeile", () => {
  it("übergeht, was zwischen Backticks steht", () => {
    expect(findScriptureEmbeds("Syntax: `![[1. Mose 49#14-15]]`")).toEqual([]);
  });

  it("findet, was daneben steht", () => {
    const funde = findScriptureEmbeds("`![[Ob#3]]` aber ![[1. Mose 49#14-15]] schon");
    expect(funde).toHaveLength(1);
    expect(funde[0].target).toBe("1. Mose 49#14-15");
  });

  it("braucht ein Gegenstück — ein einzelner Backtick ist keine Spanne", () => {
    expect(findScriptureEmbeds("` ![[1. Mose 49#14-15]]")).toHaveLength(1);
  });

  it("beachtet die Länge des Backtick-Laufs", () => {
    expect(findScriptureEmbeds("``![[1. Mose 49#14-15]]``")).toEqual([]);
    expect(findScriptureEmbeds("``![[1. Mose 49#14-15]]`")).toHaveLength(1);
  });
});
