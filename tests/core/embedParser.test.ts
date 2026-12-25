import { describe, it, expect } from "vitest";
import { parseEmbedTarget } from "../../src/core/embedParser";

const short = (target: string) => {
  const r = parseEmbedTarget(target);
  return r ? `${r.book.number}|${r.chapter}|${r.startVerse}|${r.endVerse}` : null;
};

describe("parseEmbedTarget", () => {
  it("recognises the main convention with a hash", () => {
    expect(short("1. Mose 49#14-15")).toBe("1|49|14|15");
  });

  it("recognises a single verse", () => {
    expect(short("Matthäus 24#14")).toBe("40|24|14|14");
  });

  it("recognises short names with a colon", () => {
    expect(short("1Mo 49:14-15")).toBe("1|49|14|15");
  });

  it("recognises foreign-language aliases", () => {
    expect(short("Genesis 49#14-15")).toBe("1|49|14|15");
    expect(short("gen 49:14")).toBe("1|49|14|14");
  });

  it("recognises the German comma form", () => {
    expect(short("1. Mose 49,14")).toBe("1|49|14|14");
  });

  it("cuts off display text", () => {
    expect(short("1. Mose 49#14-15|Issachar")).toBe("1|49|14|15");
  });

  it("recognises single-chapter books", () => {
    expect(short("Judas 1#3")).toBe("65|1|3|3");
  });

  it("leaves an embed with no verse alone", () => {
    // Obsidian should go on embedding the whole chapter itself.
    expect(parseEmbedTarget("1. Mose 49")).toBeNull();
    expect(parseEmbedTarget("1. Mose")).toBeNull();
  });

  it("leaves ordinary notes alone", () => {
    expect(parseEmbedTarget("Issachar war bereit")).toBeNull();
    expect(parseEmbedTarget("Andere Notiz#Überschrift")).toBeNull();
    expect(parseEmbedTarget("Bild.png")).toBeNull();
    expect(parseEmbedTarget("")).toBeNull();
  });

  it("leaves block references alone", () => {
    expect(parseEmbedTarget("Notiz#^abc123")).toBeNull();
  });

  it("refuses a chapter past the end of the book", () => {
    expect(parseEmbedTarget("1. Mose 51#1")).toBeNull();
  });
});
