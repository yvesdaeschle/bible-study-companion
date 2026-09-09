import { describe, it, expect } from "vitest";
import { scanChapter, mergeStats, emptyStats, formatStats } from "../../src/core/highlightScan";

const KAPITEL = `# Probe

###### 1
Ganz ohne Markierung.

###### 2
Hier ==🔴 rot== und ==🔵 blau==.

###### 3
Und ==von Hand== ohne Emoji.
`;

describe("scanChapter", () => {
  const stats = scanChapter(KAPITEL);

  it("zählt alle Markierungen", () => {
    expect(stats.total).toBe(3);
  });

  it("zählt je Farbe", () => {
    expect(stats.byColor.rot).toBe(1);
    expect(stats.byColor.blau).toBe(1);
    expect(stats.byColor.gelb).toBe(1); // die ohne Emoji zählt als gelb
    expect(stats.byColor.gruen).toBe(0);
  });

  it("weist Markierungen ohne Farbemoji gesondert aus", () => {
    expect(stats.legacy).toBe(1);
  });

  it("zählt markierte Verse, nicht Markierungen", () => {
    expect(stats.markedVerses).toBe(2);
  });

  it("gibt bei einem Kapitel ohne Markierung Nullen zurück", () => {
    expect(scanChapter("###### 1\nNichts.\n")).toEqual(emptyStats());
  });

  it("gibt bei leerer Datei Nullen zurück", () => {
    expect(scanChapter("")).toEqual(emptyStats());
  });

  it("übersieht Markierungen ausserhalb von Versen", () => {
    // Was vor dem ersten "###### N" steht, gehört zu keinem Vers.
    expect(scanChapter("# Titel mit ==🔴 Markierung==\n").total).toBe(0);
  });
});

describe("mergeStats", () => {
  it("summiert mehrere Kapitel", () => {
    const gesamt = mergeStats([scanChapter(KAPITEL), scanChapter(KAPITEL)]);
    expect(gesamt.total).toBe(6);
    expect(gesamt.byColor.rot).toBe(2);
    expect(gesamt.legacy).toBe(2);
    expect(gesamt.markedVerses).toBe(4);
  });

  it("gibt bei leerer Liste Nullen zurück", () => {
    expect(mergeStats([])).toEqual(emptyStats());
  });
});

describe("formatStats", () => {
  it("meldet, wenn nichts gefunden wurde", () => {
    expect(formatStats(emptyStats())).toMatch(/Keine Markierungen/);
  });

  it("nennt Gesamtzahl und Farben", () => {
    const text = formatStats(scanChapter(KAPITEL));
    expect(text).toContain("3 Markierungen");
    expect(text).toContain("rot: 1");
    expect(text).toContain("ohne Farbemoji");
  });

  it("verschweigt Farben ohne Treffer", () => {
    expect(formatStats(scanChapter("###### 1\n==🔴 x==\n"))).not.toContain("gruen");
  });
});
