import { describe, it, expect } from "vitest";
import { parseBibleLink, addPipesToMarkdown } from "../../src/core/pipeMigration";

describe("parseBibleLink", () => {
  it("recognises simple references with a verse", () => {
    const res = parseBibleLink("1. Mose 49#14");
    expect(res).not.toBeNull();
    expect(res?.book.shortName).toBe("1Mo");
    expect(res?.chapter).toBe(49);
    expect(res?.startVerse).toBe(14);
  });

  it("recognises verse ranges", () => {
    const res = parseBibleLink("1. Mose 49#14-15");
    expect(res).not.toBeNull();
    expect(res?.chapter).toBe(49);
    expect(res?.startVerse).toBe(14);
    expect(res?.endVerse).toBe(15);
  });

  it("recognises chapter-only links", () => {
    const res = parseBibleLink("Epheser 4");
    expect(res).not.toBeNull();
    expect(res?.book.shortName).toBe("Eph");
    expect(res?.chapter).toBe(4);
    expect(res?.startVerse).toBeNull();
  });

  it("recognises paths with folders and .md", () => {
    const res = parseBibleLink("_System/Bibel/01 1. Mose/1. Mose 49.md#14");
    expect(res).not.toBeNull();
    expect(res?.book.shortName).toBe("1Mo");
    expect(res?.chapter).toBe(49);
    expect(res?.startVerse).toBe(14);
  });

  it("recognises single-chapter books with a verse", () => {
    const res = parseBibleLink("Judas#4");
    expect(res).not.toBeNull();
    expect(res?.book.shortName).toBe("Jud");
    expect(res?.chapter).toBe(1);
    expect(res?.startVerse).toBe(4);
  });

  it("recognises links with Markdown title attributes", () => {
    const resDouble = parseBibleLink('Matthäus 5#1-3 "Bergpredigt"');
    expect(resDouble).not.toBeNull();
    expect(resDouble?.book.shortName).toBe("Mt");
    expect(resDouble?.chapter).toBe(5);
    expect(resDouble?.startVerse).toBe(1);
    expect(resDouble?.endVerse).toBe(3);

    const resSingle = parseBibleLink("<Matthäus 5#1-3> 'Bergpredigt'");
    expect(resSingle).not.toBeNull();
    expect(resSingle?.book.shortName).toBe("Mt");
    expect(resSingle?.startVerse).toBe(1);
    expect(resSingle?.endVerse).toBe(3);
  });

  it("refuses non-Bible links", () => {
    expect(parseBibleLink("David")).toBeNull();
    expect(parseBibleLink("Zirkel 1")).toBeNull();
    expect(parseBibleLink("Quellen#123")).toBeNull();
    expect(parseBibleLink("#nur-ein-anker")).toBeNull();
  });
});

describe("addPipesToMarkdown", () => {
  it("adds a pipe alias to a simple verse link", () => {
    const md = "Hier steht ([[1. Mose 49#14]]) im Text.";
    const res = addPipesToMarkdown(md);
    expect(res.replacements).toBe(1);
    expect(res.updated).toBe("Hier steht ([[1. Mose 49#14|1Mo 49:14]]) im Text.");
  });

  it("adds a pipe alias to verse ranges", () => {
    const md = "Siehe [[1. Mose 49#14-15]] für Details.";
    const res = addPipesToMarkdown(md);
    expect(res.replacements).toBe(1);
    expect(res.updated).toBe("Siehe [[1. Mose 49#14-15|1Mo 49:14, 15]] für Details.");
  });

  it("adds a short name to a Markdown link whose label gives the passage range", () => {
    const md = "[1. Mose 32:24-30](1. Mose 32#24)";
    const res = addPipesToMarkdown(md);
    expect(res.replacements).toBe(1);
    expect(res.updated).toBe("[1Mo 32:24-30](1. Mose 32#24)");
  });

  it("leaves Markdown links with non-matching labels unchanged", () => {
    const md = "[Jakob ringt](1. Mose 32#24) und [1. Mose 32:25-30](1. Mose 32#24)";
    const res = addPipesToMarkdown(md);
    expect(res.replacements).toBe(0);
    expect(res.updated).toBe(md);
  });

  it("adds a pipe alias to chapter-only links", () => {
    const md = "Lies [[Epheser 4]] ganz.";
    const res = addPipesToMarkdown(md);
    expect(res.replacements).toBe(1);
    expect(res.updated).toBe("Lies [[Epheser 4|Eph 4]] ganz.");
  });

  it("keeps relative paths in the link", () => {
    const md = "Verweis auf [[01 1. Mose/1. Mose 49#14]].";
    const res = addPipesToMarkdown(md);
    expect(res.replacements).toBe(1);
    expect(res.updated).toBe("Verweis auf [[01 1. Mose/1. Mose 49#14|1Mo 49:14]].");
  });

  it("leaves links that already have a pipe unchanged", () => {
    const md = "Bereits formatiert: [[1. Mose 49#14|1Mo 49:14]] und [[Richter 5#15|15]].";
    const res = addPipesToMarkdown(md);
    expect(res.replacements).toBe(0);
    expect(res.updated).toBe(md);
  });

  it("leaves embeds unchanged", () => {
    const md = "Einbettung: ![[1. Mose 49#14-15]] soll Karte bleiben.";
    const res = addPipesToMarkdown(md);
    expect(res.replacements).toBe(0);
    expect(res.updated).toBe(md);
  });

  it("leaves non-Bible links unchanged", () => {
    const md = "Über [[David]] und [[Saul]] sowie [[Zirkel 1]] und [[Quellen#123]].";
    const res = addPipesToMarkdown(md);
    expect(res.replacements).toBe(0);
    expect(res.updated).toBe(md);
  });

  it("protects inline code from replacement", () => {
    const md = "Dokumentation: `[[1. Mose 49#14]]` als Beispiel.";
    const res = addPipesToMarkdown(md);
    expect(res.replacements).toBe(0);
    expect(res.updated).toBe(md);
  });

  it("protects code blocks from replacement", () => {
    const md = "```markdown\n[[1. Mose 49#14]]\n```\nUnd im Text: [[Psalm 119#104]]";
    const res = addPipesToMarkdown(md);
    expect(res.replacements).toBe(1);
    expect(res.updated).toBe("```markdown\n[[1. Mose 49#14]]\n```\nUnd im Text: [[Psalm 119#104|Ps 119:104]]");
  });

  it("handles mixed paragraphs with several links", () => {
    const md = "Schwere Steine ([[Josua 10#10]], [[Josua 10#11|11]]) fielen.";
    const res = addPipesToMarkdown(md);
    expect(res.replacements).toBe(1);
    expect(res.updated).toBe("Schwere Steine ([[Josua 10#10|Jos 10:10]], [[Josua 10#11|11]]) fielen.");
  });

  it("leaves the frontmatter alone, with LF and CRLF", () => {
    for (const eol of ["\n", "\r\n"]) {
      const fm = `---${eol}guid: A${eol}verse: [[1. Mose 49#14]]${eol}---${eol}`;
      const res = addPipesToMarkdown(`${fm}Text [[Psalm 119#104]]`);
      expect(res.replacements).toBe(1);
      expect(res.updated).toBe(`${fm}Text [[Psalm 119#104|Ps 119:104]]`);
    }
  });

  it("does not take a later --- line for frontmatter", () => {
    const md = "Intro\n---\n[[Psalm 119#104]]\n---\n";
    expect(addPipesToMarkdown(md).replacements).toBe(1);
  });

  it("migrates a link inside a highlight and keeps the markers", () => {
    const res = addPipesToMarkdown("==🟡 siehe [[Psalm 119#104]]==");
    expect(res.updated).toBe("==🟡 siehe [[Psalm 119#104|Ps 119:104]]==");
  });
});

describe("addPipesToMarkdown in a table", () => {
  it("escapes the pipe, or the cell would end inside the link", () => {
    const { updated } = addPipesToMarkdown("| Stelle | Text |\n|---|---|\n| [[Johannes 3#16]] | erfunden |\n");
    expect(updated).toBe("| Stelle | Text |\n|---|---|\n| [[Johannes 3#16\\|Joh 3:16]] | erfunden |\n");
  });

  it("does so in a table without outer pipes too", () => {
    const { updated } = addPipesToMarkdown("Stelle | Text\n--- | ---\n[[Johannes 3#16]] | erfunden\n");
    expect(updated).toBe("Stelle | Text\n--- | ---\n[[Johannes 3#16\\|Joh 3:16]] | erfunden\n");
  });

  it("leaves running text with a plain pipe", () => {
    expect(addPipesToMarkdown("Siehe [[Johannes 3#16]].\n").updated).toBe("Siehe [[Johannes 3#16|Joh 3:16]].\n");
    expect(addPipesToMarkdown("a | b und [[Johannes 3#16]]\n\n---\n").updated).toBe("a | b und [[Johannes 3#16|Joh 3:16]]\n\n---\n");
  });

  it("does not take a rule below a line for a table", () => {
    expect(addPipesToMarkdown("[[Johannes 3#16]]\n---\n").updated).toBe("[[Johannes 3#16|Joh 3:16]]\n---\n");
  });
});
