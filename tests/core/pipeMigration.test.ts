import { describe, it, expect } from "vitest";
import { parseBibleLink, addPipesToMarkdown } from "../../src/core/pipeMigration";

describe("parseBibleLink", () => {
  it("erkennt einfache Bibelstellen mit Vers", () => {
    const res = parseBibleLink("1. Mose 49#14");
    expect(res).not.toBeNull();
    expect(res?.book.shortName).toBe("1Mo");
    expect(res?.chapter).toBe(49);
    expect(res?.startVerse).toBe(14);
  });

  it("erkennt Versbereiche", () => {
    const res = parseBibleLink("1. Mose 49#14-15");
    expect(res).not.toBeNull();
    expect(res?.chapter).toBe(49);
    expect(res?.startVerse).toBe(14);
    expect(res?.endVerse).toBe(15);
  });

  it("erkennt reine Kapitel-Links", () => {
    const res = parseBibleLink("Epheser 4");
    expect(res).not.toBeNull();
    expect(res?.book.shortName).toBe("Eph");
    expect(res?.chapter).toBe(4);
    expect(res?.startVerse).toBeNull();
  });

  it("erkennt Pfade mit Ordnern und .md", () => {
    const res = parseBibleLink("Resources/Bibel/01 1. Mose/1. Mose 49.md#14");
    expect(res).not.toBeNull();
    expect(res?.book.shortName).toBe("1Mo");
    expect(res?.chapter).toBe(49);
    expect(res?.startVerse).toBe(14);
  });

  it("erkennt Einkapitel-Bücher mit Vers", () => {
    const res = parseBibleLink("Judas#4");
    expect(res).not.toBeNull();
    expect(res?.book.shortName).toBe("Jud");
    expect(res?.chapter).toBe(1);
    expect(res?.startVerse).toBe(4);
  });

  it("lehnt Nicht-Bibel-Links ab", () => {
    expect(parseBibleLink("David")).toBeNull();
    expect(parseBibleLink("Zirkel 1")).toBeNull();
    expect(parseBibleLink("Quellen#123")).toBeNull();
    expect(parseBibleLink("#nur-ein-anker")).toBeNull();
  });
});

describe("addPipesToMarkdown", () => {
  it("ergänzt Pipe-Alias bei einfachem Vers-Link", () => {
    const md = "Hier steht ([[1. Mose 49#14]]) im Text.";
    const res = addPipesToMarkdown(md);
    expect(res.replacements).toBe(1);
    expect(res.updated).toBe("Hier steht ([[1. Mose 49#14|1Mo 49:14]]) im Text.");
  });

  it("ergänzt Pipe-Alias bei Versbereichen", () => {
    const md = "Siehe [[1. Mose 49#14-15]] für Details.";
    const res = addPipesToMarkdown(md);
    expect(res.replacements).toBe(1);
    expect(res.updated).toBe("Siehe [[1. Mose 49#14-15|1Mo 49:14, 15]] für Details.");
  });

  it("ergänzt Pipe-Alias bei reinen Kapitellinks", () => {
    const md = "Lies [[Epheser 4]] ganz.";
    const res = addPipesToMarkdown(md);
    expect(res.replacements).toBe(1);
    expect(res.updated).toBe("Lies [[Epheser 4|Eph 4]] ganz.");
  });

  it("behält relative Pfade im Link bei", () => {
    const md = "Verweis auf [[01 1. Mose/1. Mose 49#14]].";
    const res = addPipesToMarkdown(md);
    expect(res.replacements).toBe(1);
    expect(res.updated).toBe("Verweis auf [[01 1. Mose/1. Mose 49#14|1Mo 49:14]].");
  });

  it("lässt Links mit bestehender Pipe unverändert", () => {
    const md = "Bereits formatiert: [[1. Mose 49#14|1Mo 49:14]] und [[Richter 5#15|15]].";
    const res = addPipesToMarkdown(md);
    expect(res.replacements).toBe(0);
    expect(res.updated).toBe(md);
  });

  it("lässt Einbettungen unverändert", () => {
    const md = "Einbettung: ![[1. Mose 49#14-15]] soll Karte bleiben.";
    const res = addPipesToMarkdown(md);
    expect(res.replacements).toBe(0);
    expect(res.updated).toBe(md);
  });

  it("lässt Nicht-Bibel-Links unverändert", () => {
    const md = "Über [[David]] und [[Saul]] sowie [[Zirkel 1]] und [[Quellen#123]].";
    const res = addPipesToMarkdown(md);
    expect(res.replacements).toBe(0);
    expect(res.updated).toBe(md);
  });

  it("schützt Inline-Code vor Ersetzungen", () => {
    const md = "Dokumentation: `[[1. Mose 49#14]]` als Beispiel.";
    const res = addPipesToMarkdown(md);
    expect(res.replacements).toBe(0);
    expect(res.updated).toBe(md);
  });

  it("schützt Codeblöcke vor Ersetzungen", () => {
    const md = "```markdown\n[[1. Mose 49#14]]\n```\nUnd im Text: [[Psalm 119#104]]";
    const res = addPipesToMarkdown(md);
    expect(res.replacements).toBe(1);
    expect(res.updated).toBe("```markdown\n[[1. Mose 49#14]]\n```\nUnd im Text: [[Psalm 119#104|Ps 119:104]]");
  });

  it("verarbeitet gemischte Absätze mit mehreren Links", () => {
    const md = "Schwere Steine ([[Josua 10#10]], [[Josua 10#11|11]]) fielen.";
    const res = addPipesToMarkdown(md);
    expect(res.replacements).toBe(1);
    expect(res.updated).toBe("Schwere Steine ([[Josua 10#10|Jos 10:10]], [[Josua 10#11|11]]) fielen.");
  });
});
