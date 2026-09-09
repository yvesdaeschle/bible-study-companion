import { describe, it, expect } from "vitest";
import { buildEmbedViewModel } from "../../src/core/embedViewModel";
import { parseEmbedTarget } from "../../src/core/embedParser";

const KAPITEL = `# 1. Mose 49

[[1. Mose 48]] | [[1. Mose]] | [[1. Mose 50]]
***

###### 13
Sẹbulon wird am Meeresufer wohnen.

###### 14
Ịssachar ist ==🔴 ein Esel mit starken Knochen==, der sich hinlegt.

###### 15
Er wird sehen, dass der Ruheort gut ist.
`;

const vm = (ziel: string, kapitel = KAPITEL) =>
  buildEmbedViewModel(parseEmbedTarget(ziel)!, kapitel, "de");

describe("buildEmbedViewModel", () => {
  it("holt einen Einzelvers", () => {
    const modell = vm("1. Mose 49#14");
    expect(modell.verses).toHaveLength(1);
    expect(modell.verses[0].number).toBe(14);
  });

  it("holt einen Bereich in Lesereihenfolge", () => {
    expect(vm("1. Mose 49#13-15").verses.map((v) => v.number)).toEqual([13, 14, 15]);
  });

  it("zeigt Markierungen nicht an", () => {
    // Die Karte ist ein Zitat; Markierungen gehören in den Reader.
    const text = vm("1. Mose 49#14").verses[0].text;
    expect(text).toBe("Ịssachar ist ein Esel mit starken Knochen, der sich hinlegt.");
    expect(text).not.toContain("==");
    expect(text).not.toContain("🔴");
  });

  it("setzt die Überschrift im Wachtturm-Stil", () => {
    expect(vm("1. Mose 49#14").title).toBe("1. Mose 49:14");
    expect(vm("1. Mose 49#14-15").title).toBe("1. Mose 49:14, 15");
    expect(vm("1. Mose 49#13-15").title).toBe("1. Mose 49:13-15");
  });

  it("nennt die Übersetzung", () => {
    expect(vm("1. Mose 49#14").translation).toBe("NWÜ");
  });

  it("baut beide externen Links", () => {
    const modell = vm("1. Mose 49#14-15");
    expect(modell.jwLibrary).toBe("jwlibrary:///finder?bible=01049014-01049015&wtlocale=X");
    expect(modell.wol).toContain("/de/wol/b/r10/lp-x/nwtsty/1/49");
    expect(modell.wol).toContain("&v=1:49:14");
  });

  it("kappt am Kapitelende und verspricht nicht mehr, als es zeigt", () => {
    const modell = vm("1. Mose 49#14-99");
    expect(modell.verses.map((v) => v.number)).toEqual([14, 15]);
    expect(modell.title).toBe("1. Mose 49:14, 15");
    expect(modell.missing.length).toBeGreaterThan(0);
  });

  it("meldet fehlende Verse", () => {
    const mitLuecke = "###### 1\nEins.\n\n###### 3\nDrei.\n";
    const modell = vm("1. Mose 1#1-3", mitLuecke);
    expect(modell.verses.map((v) => v.number)).toEqual([1, 3]);
    expect(modell.missing).toEqual([2]);
  });

  it("gibt bei leerem Kapitel nichts zurück, ohne zu scheitern", () => {
    const modell = vm("1. Mose 49#14", "");
    expect(modell.verses).toEqual([]);
    expect(modell.missing).toEqual([14]);
    expect(modell.title).toBe("1. Mose 49:14");
  });

  it("nimmt Überschrift und Navigationszeile nicht als Vers", () => {
    const alles = vm("1. Mose 49#13-15").verses.map((v) => v.text).join(" ");
    expect(alles).not.toContain("[[1. Mose 48]]");
    expect(alles).not.toContain("***");
  });
});
