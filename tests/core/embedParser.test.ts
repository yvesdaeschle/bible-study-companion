import { describe, it, expect } from "vitest";
import { parseEmbedTarget, embedVerseCount } from "../../src/core/embedParser";

const short = (target: string) => {
  const r = parseEmbedTarget(target);
  return r ? `${r.book.number}|${r.chapter}|${r.startVerse}|${r.endVerse}` : null;
};

describe("parseEmbedTarget", () => {
  it("erkennt die Hauptkonvention mit Raute", () => {
    expect(short("1. Mose 49#14-15")).toBe("1|49|14|15");
  });

  it("erkennt einen Einzelvers", () => {
    expect(short("Matthäus 24#14")).toBe("40|24|14|14");
  });

  it("erkennt Kurznamen mit Doppelpunkt", () => {
    expect(short("1Mo 49:14-15")).toBe("1|49|14|15");
  });

  it("erkennt fremdsprachige Aliase", () => {
    expect(short("Genesis 49#14-15")).toBe("1|49|14|15");
    expect(short("gen 49:14")).toBe("1|49|14|14");
  });

  it("erkennt die deutsche Kommaform", () => {
    expect(short("1. Mose 49,14")).toBe("1|49|14|14");
  });

  it("schneidet einen Anzeigetext ab", () => {
    expect(short("1. Mose 49#14-15|Issachar")).toBe("1|49|14|15");
  });

  it("erkennt Einkapitel-Bücher", () => {
    expect(short("Judas 1#3")).toBe("65|1|3|3");
  });

  it("lässt eine Einbettung ohne Vers in Ruhe", () => {
    // Das ganze Kapitel soll Obsidian weiterhin selbst einbetten.
    expect(parseEmbedTarget("1. Mose 49")).toBeNull();
    expect(parseEmbedTarget("1. Mose")).toBeNull();
  });

  it("lässt gewöhnliche Notizen in Ruhe", () => {
    expect(parseEmbedTarget("Issachar war bereit")).toBeNull();
    expect(parseEmbedTarget("Andere Notiz#Überschrift")).toBeNull();
    expect(parseEmbedTarget("Bild.png")).toBeNull();
    expect(parseEmbedTarget("")).toBeNull();
  });

  it("lässt Blockverweise in Ruhe", () => {
    expect(parseEmbedTarget("Notiz#^abc123")).toBeNull();
  });

  it("lehnt ein Kapitel jenseits des Buchendes ab", () => {
    expect(parseEmbedTarget("1. Mose 51#1")).toBeNull();
  });
});

describe("embedVerseCount", () => {
  it("zählt einen Einzelvers als eins", () => {
    expect(embedVerseCount(parseEmbedTarget("Mt 24#14")!)).toBe(1);
  });

  it("zählt einen Bereich vollständig", () => {
    expect(embedVerseCount(parseEmbedTarget("1Mo 49:14-15")!)).toBe(2);
    expect(embedVerseCount(parseEmbedTarget("1Mo 1:1-10")!)).toBe(10);
  });
});
