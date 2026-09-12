import { describe, it, expect } from "vitest";
import { buildEmbedViewModel } from "../../src/core/embedViewModel";
import { parseEmbedTarget } from "../../src/core/embedParser";

const CHAPTER = `# 1. Mose 49

[[1. Mose 48]] | [[1. Mose]] | [[1. Mose 50]]
***

###### 13
Sẹbulon wird am Meeresufer wohnen.

###### 14
Ịssachar ist ==🔴 ein Esel mit starken Knochen==, der sich hinlegt.

###### 15
Er wird sehen, dass der Ruheort gut ist.
`;

const vm = (target: string, chapter = CHAPTER) =>
  buildEmbedViewModel(parseEmbedTarget(target)!, chapter, "de");

describe("buildEmbedViewModel", () => {
  it("holt einen Einzelvers", () => {
    const model = vm("1. Mose 49#14");
    expect(model.verses).toHaveLength(1);
    expect(model.verses[0].number).toBe(14);
  });

  it("holt einen Bereich in Lesereihenfolge", () => {
    expect(vm("1. Mose 49#13-15").verses.map((v) => v.number)).toEqual([13, 14, 15]);
  });

  it("zeigt Markierungen nicht an", () => {
    // Die Karte ist ein Zitat; Highlights gehören in den Reader.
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
    const model = vm("1. Mose 49#14-15");
    expect(model.jwLibrary).toBe("jwlibrary:///finder?bible=01049014-01049015&wtlocale=X");
    expect(model.wol).toContain("/de/wol/b/r10/lp-x/nwtsty/1/49");
    expect(model.wol).toContain("&v=1:49:14");
  });

  it("kappt am Kapitelende und verspricht nicht mehr, als es zeigt", () => {
    const model = vm("1. Mose 49#14-99");
    expect(model.verses.map((v) => v.number)).toEqual([14, 15]);
    expect(model.title).toBe("1. Mose 49:14, 15");
    expect(model.missing.length).toBeGreaterThan(0);
  });

  it("meldet fehlende Verse", () => {
    const withGap = "###### 1\nEins.\n\n###### 3\nDrei.\n";
    const model = vm("1. Mose 1#1-3", withGap);
    expect(model.verses.map((v) => v.number)).toEqual([1, 3]);
    expect(model.missing).toEqual([2]);
  });

  it("gibt bei leerem Kapitel nichts zurück, ohne zu scheitern", () => {
    const model = vm("1. Mose 49#14", "");
    expect(model.verses).toEqual([]);
    expect(model.missing).toEqual([14]);
    expect(model.title).toBe("1. Mose 49:14");
  });

  it("nimmt Überschrift und Navigationszeile nicht als Vers", () => {
    const everything = vm("1. Mose 49#13-15").verses.map((v) => v.text).join(" ");
    expect(everything).not.toContain("[[1. Mose 48]]");
    expect(everything).not.toContain("***");
  });
});
