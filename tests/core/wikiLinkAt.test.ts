import { describe, it, expect } from "vitest";
import { wikiLinkTargetAt } from "../../src/core/wikiLinkAt";

/**
 * Reading a clicked link's target back from its source line.
 *
 * Live preview shows `[[Matthäus 24#14|Mt 24:14]]` as „Mt 24:14“ and reports
 * the position where that display text begins. What the reader needs is the
 * target in front of the pipe.
 */

/** Position of the first occurrence of `needle` — where the editor would point. */
const at = (line: string, needle: string) => line.indexOf(needle);

describe("wikiLinkTargetAt", () => {
  it("reads a plain link", () => {
    const line = "Siehe [[Matthäus 24#14]] dazu.";
    expect(wikiLinkTargetAt(line, at(line, "Matthäus"))).toBe("Matthäus 24#14");
  });

  it("reads the target when the position sits in the display text", () => {
    const line = "Siehe [[Matthäus 24#14|Mt 24:14]] dazu.";
    expect(wikiLinkTargetAt(line, at(line, "Mt 24:14"))).toBe("Matthäus 24#14");
  });

  it("covers the whole link, brackets included", () => {
    const line = "[[Johannes 3#16]]";
    expect(wikiLinkTargetAt(line, 0)).toBe("Johannes 3#16");
    expect(wikiLinkTargetAt(line, line.length - 1)).toBe("Johannes 3#16");
  });

  it("picks the link under the position when a line holds several", () => {
    const line = "[[Jesaja 40#8|Jes 40:8]] und [[1. Petrus 3#4|1Pe 3:4]]";
    expect(wikiLinkTargetAt(line, at(line, "Jes 40:8"))).toBe("Jesaja 40#8");
    expect(wikiLinkTargetAt(line, at(line, "1Pe 3:4"))).toBe("1. Petrus 3#4");
  });

  it("returns null outside any link", () => {
    const line = "Siehe [[Matthäus 24#14]] dazu.";
    expect(wikiLinkTargetAt(line, at(line, "Siehe"))).toBeNull();
    expect(wikiLinkTargetAt(line, at(line, "dazu"))).toBeNull();
    expect(wikiLinkTargetAt(line, line.length)).toBeNull();
  });

  it("does not treat the first character after a link as part of it", () => {
    const line = "[[Matthäus 24#14]]x";
    expect(wikiLinkTargetAt(line, at(line, "x"))).toBeNull();
  });

  it("leaves embeds alone — those are cards, not links", () => {
    const line = "![[Matthäus 24#14]]";
    expect(wikiLinkTargetAt(line, at(line, "Matthäus"))).toBeNull();
  });

  it("drops a table's escaped pipe", () => {
    const line = "| [[Matthäus 24#14\\|Mt 24:14]] | Predigt |";
    expect(wikiLinkTargetAt(line, at(line, "Mt 24:14"))).toBe("Matthäus 24#14");
  });

  it("ignores an unclosed link", () => {
    const line = "Siehe [[Matthäus 24#14 dazu.";
    expect(wikiLinkTargetAt(line, at(line, "Matthäus"))).toBeNull();
  });

  it("returns null for a link with nothing before the pipe", () => {
    const line = "[[|leer]]";
    expect(wikiLinkTargetAt(line, at(line, "leer"))).toBeNull();
  });

  it("reads multi-verse target with range anchor", () => {
    const line = "Siehe [[Matthäus 5#1-3]] im Text.";
    expect(wikiLinkTargetAt(line, at(line, "Matthäus"))).toBe("Matthäus 5#1-3");
  });

  it("reads standard Markdown links [alias](target)", () => {
    const line = "Siehe [Mt 5:1-3](Matthäus 5#1-3) dazu.";
    expect(wikiLinkTargetAt(line, at(line, "Mt 5:1-3"))).toBe("Matthäus 5#1-3");
    expect(wikiLinkTargetAt(line, at(line, "Matthäus"))).toBe("Matthäus 5#1-3");
  });

  it("reads Markdown links with angle brackets [alias](<target>)", () => {
    const line = "Siehe [Mt 5:1-3](<Matthäus 5#1-3>) dazu.";
    expect(wikiLinkTargetAt(line, at(line, "Mt 5:1-3"))).toBe("Matthäus 5#1-3");
  });

  it("reads Markdown links with optional title [alias](target \"title\")", () => {
    const line = 'Siehe [Mt 5:1-3](Matthäus 5#1-3 "Bergpredigt") dazu.';
    expect(wikiLinkTargetAt(line, at(line, "Mt 5:1-3"))).toBe("Matthäus 5#1-3");
    expect(wikiLinkTargetAt(line, at(line, "Bergpredigt"))).toBe("Matthäus 5#1-3");
  });
});
