import { describe, it, expect } from "vitest";
import { scanChapter, mergeStats, emptyStats, formatStats } from "../../src/core/highlightScan";

const CHAPTER = `# Probe

###### 1
Ganz ohne Markierung.

###### 2
Hier ==🔴 rot== und ==🔵 blau==.

###### 3
Und ==von Hand== ohne Emoji.
`;

describe("scanChapter", () => {
  const stats = scanChapter(CHAPTER);

  it("zählt alle Markierungen", () => {
    expect(stats.total).toBe(3);
  });

  it("zählt je Farbe", () => {
    expect(stats.byColor.rot).toBe(1);
    expect(stats.byColor.blau).toBe(1);
    expect(stats.byColor.gelb).toBe(1); // die without Emoji zählt als gelb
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
    // Whatever stands before the first "###### N" belongs to no verse.
    expect(scanChapter("# Titel mit ==🔴 Markierung==\n").total).toBe(0);
  });
});

describe("mergeStats", () => {
  it("summiert mehrere Kapitel", () => {
    const total = mergeStats([scanChapter(CHAPTER), scanChapter(CHAPTER)]);
    expect(total.total).toBe(6);
    expect(total.byColor.rot).toBe(2);
    expect(total.legacy).toBe(2);
    expect(total.markedVerses).toBe(4);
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
    const text = formatStats(scanChapter(CHAPTER));
    expect(text).toContain("3 Markierungen");
    expect(text).toContain("rot: 1");
    expect(text).toContain("ohne Farbemoji");
  });

  it("verschweigt Farben ohne Treffer", () => {
    expect(formatStats(scanChapter("###### 1\n==🔴 x==\n"))).not.toContain("gruen");
  });
});
