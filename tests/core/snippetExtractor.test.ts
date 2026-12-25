import { describe, it, expect } from "vitest";
import {
  noteCardTitle,
  extractSnippet,
  frontmatterLength,
  markHit,
  noteBodyPreview,
} from "../../src/core/snippetExtractor";
import { bestOf } from "../__tests__/support/timing";

describe("frontmatterLength", () => {
  it("measures an existing frontmatter", () => {
    const text = '---\nverse: "[[1. Mose 49#14]]"\n---\nInhalt.';
    expect(text.slice(frontmatterLength(text))).toBe("Inhalt.");
  });

  it("returns zero when there is no frontmatter", () => {
    expect(frontmatterLength("Einfach Text.")).toBe(0);
  });

  it("is not fooled by a separator in the middle of the text", () => {
    expect(frontmatterLength("Text\n---\nmehr")).toBe(0);
  });
});

describe("extractSnippet", () => {
  const DOKUMENT = `---
tags: [studium]
---

Erster Absatz, der nichts mit der Sache zu tun hat.

Das zeigt sich in [[1. Mose 49#15]], wo es heisst, dass er bereit war.

Letzter Absatz.
`;
  const offset = DOKUMENT.indexOf("[[1. Mose 49#15]]");
  const len = "[[1. Mose 49#15]]".length;

  it("returns the paragraph around the hit", () => {
    const s = extractSnippet(DOKUMENT, offset, len);
    expect(s.text).toBe(
      "Das zeigt sich in [[1. Mose 49#15]], wo es heisst, dass er bereit war.",
    );
  });

  it("takes neither frontmatter nor neighbouring paragraphs along", () => {
    const s = extractSnippet(DOKUMENT, offset, len);
    expect(s.text).not.toContain("tags:");
    expect(s.text).not.toContain("Erster Absatz");
    expect(s.text).not.toContain("Letzter Absatz");
  });

  it("points at the scripture reference with its positions", () => {
    const s = extractSnippet(DOKUMENT, offset, len);
    expect(s.text.slice(s.matchStart, s.matchEnd)).toBe("[[1. Mose 49#15]]");
  });

  it("copes with a hit in the first paragraph", () => {
    const text = "Gleich am Anfang [[1. Mose 1#1]] steht es.";
    const s = extractSnippet(text, text.indexOf("[["), 15);
    expect(s.text).toBe(text);
    expect(s.matchStart).toBe(text.indexOf("[["));
  });

  it("copes with a hit at the end of the file with no blank line after", () => {
    const text = "Zum Schluss noch 1Mo 49:14";
    const s = extractSnippet(text, text.indexOf("1Mo"), 10);
    expect(s.text).toBe(text);
  });

  it("trims a long paragraph around the hit", () => {
    const filling = "Wort ".repeat(200);
    const text = `${filling}[[1. Mose 49#14]]${filling}`;
    const s = extractSnippet(text, filling.length, 17, 120);

    expect(s.text.length).toBeLessThanOrEqual(140);
    expect(s.truncatedBefore).toBe(true);
    expect(s.truncatedAfter).toBe(true);
    // And the scripture reference is still visible all the same.
    expect(s.text).toContain("[[1. Mose 49#14]]");
    expect(s.text.slice(s.matchStart, s.matchEnd)).toBe("[[1. Mose 49#14]]");
  });

  it("reports nothing truncated when the paragraph fits", () => {
    const s = extractSnippet(DOKUMENT, offset, len);
    expect(s.truncatedBefore).toBe(false);
    expect(s.truncatedAfter).toBe(false);
  });

  it("copes with empty text", () => {
    const s = extractSnippet("", 0, 0);
    expect(s.text).toBe("");
  });
});

describe("noteBodyPreview", () => {
  const NOTE = `---
verse: "[[1. Mose 49#14]]"
highlight: "Beispielauszug aus der Notiz"
---

> [!quote] 1. Mose 49:14
> Ein kurzer Beispielvers steht hier.

Kein Schimpfwort. Der Esel war das Lasttier schlechthin.
`;

  it("shows your own thought", () => {
    expect(noteBodyPreview(NOTE)).toBe(
      "Kein Schimpfwort. Der Esel war das Lasttier schlechthin.",
    );
  });

  it("hides the frontmatter", () => {
    expect(noteBodyPreview(NOTE)).not.toContain("verse:");
    expect(noteBodyPreview(NOTE)).not.toContain("highlight:");
  });

  it("hides the inserted verse quote", () => {
    // The verse sits right beside it in the study pane anyway.
    expect(noteBodyPreview(NOTE)).not.toContain("[!quote]");
    expect(noteBodyPreview(NOTE)).not.toContain("Ịssachar");
  });

  it("returns nothing for a note that is still empty", () => {
    const empty = '---\nverse: "x"\n---\n\n> [!quote] 1. Mose 49:14\n> Text.\n\n';
    expect(noteBodyPreview(empty)).toBe("");
  });

  it("truncates long notes at a word boundary", () => {
    const lang = `---\nverse: "x"\n---\n\n${"Gedanke ".repeat(200)}`;
    const preview = noteBodyPreview(lang, 100);
    expect(preview.length).toBeLessThanOrEqual(101);
    expect(preview.endsWith("…")).toBe(true);
  });

  it("copes with a note that has no frontmatter", () => {
    expect(noteBodyPreview("Nur ein Gedanke.")).toBe("Nur ein Gedanke.");
  });
});

/**
 * Notes with Windows line endings.
 *
 * Between two paragraphs there stands `\r\n\r\n`, which does not contain
 * `\n\n`. The paragraph search therefore never matched, the snippet spanned
 * the whole file and was bluntly trimmed around the hit — straight across
 * paragraph boundaries.
 */
describe("extractSnippet — Windows line endings", () => {
  const CRLF = [
    "Erster Absatz, der nichts mit der Sache zu tun hat.",
    "",
    "Hier steht 1Mo 49:14 mitten im Text.",
    "",
    "Dritter Absatz, ebenfalls unbeteiligt.",
  ].join("\r\n");

  it("cuts out the paragraph around the hit", () => {
    const snippet = extractSnippet(CRLF, CRLF.indexOf("1Mo 49:14"), "1Mo 49:14".length);

    expect(snippet.text).toBe("Hier steht 1Mo 49:14 mitten im Text.");
    expect(snippet.text.slice(snippet.matchStart, snippet.matchEnd)).toBe("1Mo 49:14");
  });

  it("takes neither the paragraph before nor the one after", () => {
    const snippet = extractSnippet(CRLF, CRLF.indexOf("1Mo 49:14"), "1Mo 49:14".length);

    expect(snippet.text).not.toContain("Erster Absatz");
    expect(snippet.text).not.toContain("Dritter Absatz");
  });

  it("skips the frontmatter here too", () => {
    const withHeader = `---\r\ntags: [x]\r\n---\r\n\r\nSiehe 1Mo 49:14 dazu.`;
    const snippet = extractSnippet(withHeader, withHeader.indexOf("1Mo 49:14"), "1Mo 49:14".length);

    expect(snippet.text).toBe("Siehe 1Mo 49:14 dazu.");
    expect(snippet.text.slice(snippet.matchStart, snippet.matchEnd)).toBe("1Mo 49:14");
  });

  it("copes with mixed line endings", () => {
    const gemischt = "Absatz eins.\n\nHier 1Mo 49:14 drin.\r\n\r\nAbsatz drei.";
    const snippet = extractSnippet(gemischt, gemischt.indexOf("1Mo 49:14"), "1Mo 49:14".length);

    expect(snippet.text).toBe("Hier 1Mo 49:14 drin.");
  });
});

/*
 * The highlight goes into the source, because the snippet is rendered.
 *
 * Before, the snippet was split as raw text into five spans, which is why
 * `![[1. Mose 1#1-3]]` stood literally in the card. Now it goes through the
 * Markdown renderer — the character positions do not survive that, so the
 * marker has to go in beforehand.
 */
describe("markHit", () => {
  it("wraps a reference alone in inline code together with its backticks", () => {
    expect(markHit("Merkvers `Joh 3:16` lernen", 10, 18)).toBe('Merkvers <span class="bsc-mention">`Joh 3:16`</span> lernen');
  });

  it("wraps exactly the range", () => {
    expect(markHit("Siehe 1Mo 49:14 dazu.", 6, 15)).toBe(
      'Siehe <span class="bsc-mention">1Mo 49:14</span> dazu.',
    );
  });

  it("leaves the rest of the text character for character", () => {
    const text = "Ein **fetter** Absatz mit 1Mo 49:14 und einem Rest.";
    const highlighted = markHit(text, 26, 35);
    expect(highlighted.replace(/<\/?span[^>]*>/g, "")).toBe(text);
  });

  it("does not touch an empty range", () => {
    // A hit in the frontmatter yields 0/0 — there is nothing to highlight
    // there, and an empty span at the start of the text would be noise.
    expect(markHit("Irgendein Absatz.", 0, 0)).toBe("Irgendein Absatz.");
  });

  it("does not touch ranges outside the text", () => {
    expect(markHit("kurz", 2, 99)).toBe("kurz");
    expect(markHit("kurz", -1, 2)).toBe("kurz");
  });
});

/*
 * The snippet is fetched per hit — so it must not search the file per hit.
 *
 * `lastIndexOf("\r\n\r\n", offset)` used to stand here beside
 * `lastIndexOf("\n\n", offset)`, so that CRLF files got their paragraphs too.
 * But in an ordinary LF file `\r\n\r\n` occurs nowhere, and both searches
 * then ran over the whole file — once backwards, once forwards, per hit.
 * Measured against an invented but not impossible file: 0.5 MB 504 ms · 1 MB
 * 1975 ms · 2 MB 8163 ms · 4 MB 32 091 ms. Doubling cost four times as much.
 *
 * `findMentions` had already shed the same quadratic one layer down — here it
 * stood untouched, and `indexFileInto` does not yield within a file: the
 * interface froze, at startup and again after every save of the same file.
 */
describe("extractSnippet — cost", () => {
  const paragraph =
    "Der Bruder erklärte, dass Jehova die Seinen nicht verlässt, und verwies " +
    "dabei auf Jes 40:8 sowie auf weitere Stellen im Text.\n\n";

  function miss(mb: number, runs = 1): { duration: number; refs: number } {
    const text = paragraph.repeat(Math.round((mb * 1_000_000) / paragraph.length));
    const refs: number[] = [];
    for (let i = 0; i < text.length; i += paragraph.length) refs.push(i + 90);

    const duration = bestOf(runs, () => {
      for (const s of refs) extractSnippet(text, s, 9);
    });
    return { duration, refs: refs.length };
  }

  /*
   * An absolute bound, not a growth ratio.
   *
   * A ratio would be blunt here: quadratically, twice the file costs four
   * times as much, and any bound meant to survive noise already sits above
   * that. That is exactly what the first attempt at this test foundered on —
   * it was green while the bug was back in.
   *
   * The numbers are far enough apart that a fixed limit holds: 1975 ms with
   * the quadratic, 2 ms without it. Anything under a quarter of a second is
   * healthy, and the limit leaves a hundredfold headroom over the healthy
   * version — enough for a slow or busy machine.
   */
  it.runIf(process.env.BSC_PERF === "1")("[perf] stays well under a quarter second for a 1 MB file", () => {
    miss(0.25); // warm up
    // Fastest of three runs: one slow scheduler slice on a busy runner must
    // not fail healthy code; the bug is slow in every run.
    const { duration, refs } = miss(1, 3);
    expect(duration, `${refs} snippets from 1 MB in ${duration.toFixed(0)} ms (best of 3)`).toBeLessThan(250);
  }, 120000);

  it("finds paragraph boundaries in a CRLF file too", () => {
    const text = "Erster Absatz.\r\n\r\nZweiter mit 1Mo 49:14 darin.\r\n\r\nDritter Absatz.";
    const snippet = extractSnippet(text, text.indexOf("1Mo"), 9);
    expect(snippet.text).toBe("Zweiter mit 1Mo 49:14 darin.");
    expect(snippet.text.slice(snippet.matchStart, snippet.matchEnd)).toBe("1Mo 49:14");
  });
});

/** E12: a note card is titled by the note's first line, not by the verse text. Texts invented. */
describe("noteCardTitle", () => {
  it("takes the first line after frontmatter and quoted verse, without Markdown signs", () => {
    expect(noteCardTitle("---\ntype: bible-note\nverse: x\n---\n\n> Ein Esel mit Knochen.\n\n## **Lastträger** im _Alltag_\n\nMehr.", "1Mo 49-14 Esel")).toBe("Lastträger im Alltag");
    expect(noteCardTitle("- [ ] Mit [[Römer 8#28|Röm 8:28]] und [Link](https://x.y) vergleichen", "x")).toBe("Mit Röm 8:28 und Link vergleichen");
    expect(noteCardTitle("1. `Frage`: ==wer== war ~~es~~?", "x")).toBe("Frage: wer war es?");
  });

  it("shortens a long line at a word boundary", () => {
    const title = noteCardTitle("Falorin mirabund quarel solvetan lorem zeradin tessivon orinth pelavor edamar mirabund quarel", "x");
    expect(title.length).toBeLessThanOrEqual(61);
    expect(title.endsWith("…")).toBe(true);
    expect(title).not.toMatch(/\s…$/);
  });

  it("falls back to the given title for an empty note", () => {
    expect(noteCardTitle("---\nverse: x\n---\n\n> Nur der Vers.\n", "1Mo 49-14 Esel")).toBe("1Mo 49-14 Esel");
    expect(noteCardTitle("", "Leer")).toBe("Leer");
  });
});
