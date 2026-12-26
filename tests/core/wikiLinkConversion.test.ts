import { describe, it, expect } from "vitest";
import { bestOf } from "../__tests__/support/timing";
import { convertMentionsToWikiLinks, planWikiLinkConversion } from "../../src/core/wikiLinkConversion";
import { findMentions } from "../../src/core/mentionScanner";

/** „Bibelstellen in Wiki-Links umwandeln“: what changes and, above all, what does not. */

const convert = (text: string) => convertMentionsToWikiLinks(text).updated;

describe("convertMentionsToWikiLinks — what changes", () => {
  it("anchors on the first verse and shows the short form", () => {
    expect(convert("Siehe 1Mo 49:14.")).toBe("Siehe [[1. Mose 49#14|1Mo 49:14]].");
    expect(convert("Lies 1. Mose 49:14-16!")).toBe("Lies [[1. Mose 49#14|1Mo 49:14-16]]!");
    expect(convert("Off 21:3, 4")).toBe("[[Offenbarung 21#3|Off 21:3, 4]]");
  });

  it("converts a passage across chapters", () => {
    expect(convert("Jakobs Tod: 1Mo 49:33–50:2")).toBe("Jakobs Tod: [[1. Mose 49#33|1Mo 49:33-50:2]]");
  });

  it("converts every passage of a chain, each with its book", () => {
    expect(convert("Jes 1:18; 38:17-19")).toBe("[[Jesaja 1#18|Jes 1:18]]; [[Jesaja 38#17|Jes 38:17-19]]");
  });

  it("names a one-chapter book's file without a chapter", () => {
    expect(convert("Judas 5")).toBe("[[Judas#5|Jud 5]]");
    expect(convert("`Joh 3:16`"), "code stays as it is").toBe("`Joh 3:16`");
    expect(convert("Jud 1:5")).toBe("[[Judas#5|Jud 5]]");
  });

  it("escapes the pipe in a table row", () => {
    expect(convert("| Stelle | Thema |\n| --- | --- |\n| Joh 3:16 | Liebe |")).toBe(
      "| Stelle | Thema |\n| --- | --- |\n| [[Johannes 3#16\\|Joh 3:16]] | Liebe |",
    );
  });

  it("keeps quotes, lists and highlights around the link", () => {
    expect(convert("> - ==Joh 3:16==")).toBe("> - ==[[Johannes 3#16|Joh 3:16]]==");
  });

  it("reads back as the same passages", () => {
    const text = "1Mo 49:14-16 und 1Mo 49:33-50:2 und Jes 1:18; 38:17";
    const before = findMentions(text).map((m) => [m.chapter, m.startVerse, m.endChapter, m.endVerse]);
    const after = findMentions(convert(text)).map((m) => [m.chapter, m.startVerse, m.endChapter, m.endVerse]);
    expect(after).toEqual(before);
    expect(findMentions(convert(text)).every((m) => m.form === "wikilink")).toBe(true);
  });

  it("is done after one pass", () => {
    const once = convert("Siehe Joh 3:16 und 1Mo 49:33-50:2.");
    expect(convertMentionsToWikiLinks(once).replacements).toBe(0);
  });

  it("reports line and wording for the preview", () => {
    expect(planWikiLinkConversion("Titelzeile\n\nSiehe Joh 3:16.")).toEqual([
      { offset: 18, original: "Joh 3:16", replacement: "[[Johannes 3#16|Joh 3:16]]", line: 3 },
    ]);
  });
});

describe("convertMentionsToWikiLinks — what stays untouched", () => {
  const untouched = (text: string) => expect(convertMentionsToWikiLinks(text)).toMatchObject({ updated: text, replacements: 0 });

  it("leaves the frontmatter alone", () => {
    const text = "---\nverse: Joh 3:16\nthema: 1Mo 49:14\n---\nText ohne Stelle.";
    untouched(text);
    expect(convert("---\nverse: Joh 3:16\n---\nSiehe Joh 3:16.")).toBe(
      "---\nverse: Joh 3:16\n---\nSiehe [[Johannes 3#16|Joh 3:16]].",
    );
  });

  it("leaves fenced code alone, also unclosed and inside a quote", () => {
    untouched("```\nJoh 3:16\n```");
    untouched("~~~~md\nJoh 3:16\n~~~~");
    untouched("> ```\n> Joh 3:16\n> ```");
    untouched("Text\n```\nJoh 3:16 ohne Ende");
    expect(convert("```\nJoh 3:16\n```\nJoh 3:17")).toBe("```\nJoh 3:16\n```\n[[Johannes 3#17|Joh 3:17]]");
  });

  it("leaves inline code alone", () => {
    untouched("Schreib `Joh 3:16` oder ``1Mo 49:14``.");
  });

  it("leaves every existing link, embed and URL alone, whatever it points at", () => {
    untouched("[[Johannes 3#16]] [[Johannes 3#16|Joh 3:16]] ![[1. Mose 49#14-15]]");
    untouched("[[Meine Notiz zu Joh 3:16]] und [[Notiz#Joh 3:16]]");
    untouched("[Joh 3:16](https://example.org/bible/joh/3) ![Bild Joh 3:16](bild.png)");
    untouched("https://example.org/Joh 3:16 ist kein Link mehr, aber https://example.org/Joh3:16 schon");
    untouched("[Joh 3:16][ext]\n\n[ext]: https://example.org/Joh 3:16");
  });

  it("joins nothing across a protected part", () => {
    untouched("Joh [[Notiz]] 3:16");
  });

  it("leaves comments, math and HTML alone", () => {
    untouched("%% Joh 3:16 %%");
    untouched("<!-- Joh 3:16 -->");
    untouched("$$\nJoh 3:16\n$$");
    untouched('<span title="Joh 3:16">x</span>');
  });

  it("leaves headings alone", () => {
    untouched("## Joh 3:16 — die Liebe Gottes");
  });

  it("keeps the mention rules: clock times, decimal commas and short forms without colon", () => {
    untouched("Termin Mi 5, 6 Uhr. Nach Rom. 12,5 Stunden. Kapitel 3:16 Uhr.");
  });
});

describe("short forms that are words too", () => {
  it("are not rewritten unasked", () => {
    expect(convertMentionsToWikiLinks("Mi 7:18 Gottesdienst").replacements).toBe(0);
    expect(convertMentionsToWikiLinks("Treffen am 5:10 Uhr").replacements).toBe(0);
    expect(convertMentionsToWikiLinks("Siehe auch Ob 3 dazu.").replacements).toBe(0);
    expect(convertMentionsToWikiLinks("Siehe Joh 3:16.").replacements).toBe(1);
  });
});

describe("a continuation of a short form that is a word too", () => {
  it("stays out with the form in front of it", () => {
    expect(convertMentionsToWikiLinks("Am 5:10; 6:2 Uhr").replacements).toBe(0);
    expect(convertMentionsToWikiLinks("Mi 7:18, 7:19 Gottesdienst").replacements).toBe(0);
  });

  it("a book of its own behind it counts again, and an ordinary book keeps its chain", () => {
    expect(convertMentionsToWikiLinks("Am 5:10; 6:2; Joh 3:16; 4:2").updated).toBe(
      "Am 5:10; 6:2; [[Johannes 3#16|Joh 3:16]]; [[Johannes 4#2|Joh 4:2]]",
    );
  });
});

describe("links of any length", () => {
  it("stay links, whatever their URL or their text", () => {
    const url = `https://example.org/${"x".repeat(5000)}`;
    expect(convertMentionsToWikiLinks(`[Joh 3:16](${url})`).replacements).toBe(0);
    expect(convertMentionsToWikiLinks(`![Joh 3:16](${url})`).replacements).toBe(0);
    const alias = "Text ".repeat(500);
    expect(convertMentionsToWikiLinks(`[[Notiz|${alias}Joh 3:16]]`).replacements).toBe(0);
    expect(convertMentionsToWikiLinks(`[${alias}Joh 3:16](ziel)`).replacements).toBe(0);
    expect(convertMentionsToWikiLinks(`[${alias}Joh 3:16][ziel]`).replacements).toBe(0);
  });

  it("an open bracket with no end is running text, also beside a link", () => {
    expect(convertMentionsToWikiLinks("[Joh 3:16").replacements).toBe(1);
    expect(convertMentionsToWikiLinks("[a [Joh 3:16\n](b)").replacements).toBe(1);
    expect(convertMentionsToWikiLinks("[x] Joh 3:16 [y](z)").updated).toBe("[x] [[Johannes 3#16|Joh 3:16]] [y](z)");
  });

  it("finds the scheme of a URL wherever it stands", () => {
    expect(convertMentionsToWikiLinks("siehe https://example.org/Joh-3:16 dort").replacements).toBe(0);
    expect(convertMentionsToWikiLinks("(HTTP://example.org/Joh%203:16)").replacements).toBe(0);
    expect(convertMentionsToWikiLinks("Joh 3:16://x").replacements).toBe(1);
  });

  it.runIf(process.env.BSC_PERF === "1")("[perf] takes under a second for 200 KB that used to take many", { timeout: 120000 }, () => {
    for (const text of ["a-".repeat(100_000), " ".repeat(200_000), "[".repeat(200_000), "[a](".repeat(50_000), "a://".repeat(50_000)]) {
      const took = bestOf(3, () => void convertMentionsToWikiLinks(text));
      expect(took, `${text.slice(0, 4)}…: ${took.toFixed(0)} ms (best of 3)`).toBeLessThan(1000);
    }
  });
});

describe("what reads as a time stays as it is", () => {
  const convert = (text: string) => convertMentionsToWikiLinks(text).updated;

  it("a first name with a clock's round minutes", () => {
    expect(convert("Treffen mit Markus 9:30 im Büro.")).toBe("Treffen mit Markus 9:30 im Büro.");
    expect(convert("Daniel 8:15 kommt.")).toBe("Daniel 8:15 kommt.");
  });

  it("anything with „Uhr“ behind it", () => {
    expect(convert("Lukas 7:32 Uhr Frühstück.")).toBe("Lukas 7:32 Uhr Frühstück.");
    expect(convert("Joh 3:16 Uhr")).toBe("Joh 3:16 Uhr");
    expect(convert("1. Samuel 9:30 Uhr")).toBe("1. Samuel 9:30 Uhr");
  });

  it("recognises decomposed NFD first names as times too", () => {
    const nfd = "Treffen mit Mattha\u0308us 9:30 im Büro.";
    expect(convert(nfd)).toBe(nfd);
  });

  it("not the references that only look close", () => {
    expect(convert("Johannes 3:16")).toBe("[[Johannes 3#16|Joh 3:16]]");
    expect(convert("Mk 9:30")).toBe("[[Markus 9#30|Mk 9:30]]");
    expect(convert("1. Timotheus 3:15")).toBe("[[1. Timotheus 3#15|1Ti 3:15]]");
    expect(convert("Markus 9:30-32")).toBe("[[Markus 9#30|Mk 9:30-32]]");
    expect(convert("Römer 8:30")).toBe("[[Römer 8#30|Röm 8:30]]");
  });
});
