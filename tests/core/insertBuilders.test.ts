import { describe, it, expect } from "vitest";
import { buildLink, buildEmbed, buildQuote, anchorFor } from "../../src/core/insertBuilders";
import { parseReference } from "../../src/core/referenceParser";
import { parseEmbedTarget } from "../../src/core/embedParser";

const ref = (s: string) => parseReference(s)!;

describe("anchorFor", () => {
  it("anchors on the first verse", () => {
    expect(anchorFor(ref("1. Mose 49:14-15"))).toBe("1. Mose 49#14");
  });

  it("uses the full book name, as the files are named", () => {
    expect(anchorFor(ref("1Mo 49:14"))).toBe("1. Mose 49#14");
    expect(anchorFor(ref("mt 24:14"))).toBe("Matthäus 24#14");
  });
});

describe("buildLink", () => {
  it("builds a link to a single verse", () => {
    expect(buildLink(ref("1. Mose 49:14"))).toBe("[[1. Mose 49#14|1Mo 49:14]]");
  });

  it("anchors a range on the first verse but displays the range", () => {
    expect(buildLink(ref("1. Mose 49:14-15"))).toBe("[[1. Mose 49#14|1Mo 49:14, 15]]");
    expect(buildLink(ref("1. Mose 1:1-3"))).toBe("[[1. Mose 1#1|1Mo 1:1-3]]");
  });

  it("omits the anchor for a whole chapter", () => {
    expect(buildLink(ref("Psalm 23"))).toBe("[[Psalm 23|Ps 23]]");
  });

  it("uses the spelling that is in the vault", () => {
    expect(buildLink(ref("gen 49:14"))).toContain("[[1. Mose 49#14");
  });
});

describe("buildEmbed", () => {
  it("writes a single verse with no range", () => {
    expect(buildEmbed(ref("Matthäus 24:14"))).toBe("![[Matthäus 24#14]]");
  });

  it("writes a range out", () => {
    expect(buildEmbed(ref("1. Mose 49:14-15"))).toBe("![[1. Mose 49#14-15]]");
    expect(buildEmbed(ref("1. Mose 1:1-3"))).toBe("![[1. Mose 1#1-3]]");
  });

  it("produces something our own post-processor reads back", () => {
    for (const input of ["1. Mose 49:14", "1. Mose 49:14-15", "Mt 24:14", "Off 21:3-4"]) {
      const reference = ref(input);
      const embed = buildEmbed(reference);
      const target = embed.slice(3, -2); // ![[ … ]]
      const back = parseEmbedTarget(target);
      expect(back?.book.number, input).toBe(reference.book.number);
      expect(back?.chapter, input).toBe(reference.chapter);
      expect(back?.startVerse, input).toBe(reference.startVerse);
      expect(back?.endVerse, input).toBe(reference.endVerse);
    }
  });

  it("stays with Obsidian's own embed for a whole chapter", () => {
    const embed = buildEmbed(ref("Psalm 23"));
    expect(embed).toBe("![[Psalm 23]]");
    expect(parseEmbedTarget("Psalm 23")).toBeNull();
  });

  it("preserves disjoint verse ranges in embeds", () => {
    const disjoint = parseEmbedTarget("Psalm 77#1-2, 4")!;
    expect(buildEmbed(disjoint)).toBe("![[Psalm 77#1-2, 4]]");
  });
});

describe("buildQuote", () => {
  const V14 = "Erster Beispielvers aus dem Testkapitel.";
  const V15 = "Zweiter Beispielvers folgt unmittelbar danach.";

  it("builds a quote block with a source line", () => {
    expect(buildQuote(ref("1. Mose 49:14"), [{ number: 14, text: V14 }])).toBe(
      `> [!quote] 1. Mose 49:14\n> ${V14}`,
    );
  });

  it("omits the verse number for a single verse", () => {
    const quoteText = buildQuote(ref("1. Mose 49:14"), [{ number: 14, text: V14 }]);
    expect(quoteText).not.toContain("**14**");
  });

  it("prefixes the numbers when there are several verses", () => {
    const quoteText = buildQuote(ref("1. Mose 49:14-15"), [
      { number: 14, text: V14 },
      { number: 15, text: V15 },
    ]);
    expect(quoteText).toBe(
      `> [!quote] 1. Mose 49:14, 15\n> **14** ${V14}\n> **15** ${V15}`,
    );
  });

  it("puts every line inside the quote block", () => {
    const quoteText = buildQuote(ref("1. Mose 49:14"), [{ number: 14, text: "Eins\nZwei" }]);
    for (const line of quoteText.split("\n")) expect(line.startsWith(">")).toBe(true);
  });

  it("copes with empty verse text", () => {
    const quoteText = buildQuote(ref("1. Mose 49:14"), []);
    expect(quoteText.split("\n")[0]).toContain("1. Mose 49:14");
    expect(quoteText.split("\n").every((z) => z.startsWith(">"))).toBe(true);
  });
});
