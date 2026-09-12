import { describe, it, expect } from "vitest";
import {
  extractSnippet,
  frontmatterLength,
  markHit,
  noteBodyPreview,
} from "../../src/core/snippetExtractor";

describe("frontmatterLength", () => {
  it("misst ein vorhandenes Frontmatter", () => {
    const text = '---\nverse: "[[1. Mose 49#14]]"\n---\nInhalt.';
    expect(text.slice(frontmatterLength(text))).toBe("Inhalt.");
  });

  it("gibt ohne Frontmatter null zurück", () => {
    expect(frontmatterLength("Einfach Text.")).toBe(0);
  });

  it("lässt sich von einem Trenner mitten im Text nicht täuschen", () => {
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

  it("liefert den Absatz um die Fundstelle", () => {
    const s = extractSnippet(DOKUMENT, offset, len);
    expect(s.text).toBe(
      "Das zeigt sich in [[1. Mose 49#15]], wo es heisst, dass er bereit war.",
    );
  });

  it("nimmt weder Frontmatter noch Nachbarabsätze mit", () => {
    const s = extractSnippet(DOKUMENT, offset, len);
    expect(s.text).not.toContain("tags:");
    expect(s.text).not.toContain("Erster Absatz");
    expect(s.text).not.toContain("Letzter Absatz");
  });

  it("zeigt mit den Positionen auf die Bibelstelle", () => {
    const s = extractSnippet(DOKUMENT, offset, len);
    expect(s.text.slice(s.matchStart, s.matchEnd)).toBe("[[1. Mose 49#15]]");
  });

  it("verträgt eine Fundstelle im ersten Absatz", () => {
    const text = "Gleich am Anfang [[1. Mose 1#1]] steht es.";
    const s = extractSnippet(text, text.indexOf("[["), 15);
    expect(s.text).toBe(text);
    expect(s.matchStart).toBe(text.indexOf("[["));
  });

  it("verträgt eine Fundstelle am Dateiende ohne Leerzeile danach", () => {
    const text = "Zum Schluss noch 1Mo 49:14";
    const s = extractSnippet(text, text.indexOf("1Mo"), 10);
    expect(s.text).toBe(text);
  });

  it("kürzt einen langen Absatz um die Fundstelle herum", () => {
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

  it("meldet nichts abgeschnitten, wenn der Absatz passt", () => {
    const s = extractSnippet(DOKUMENT, offset, len);
    expect(s.truncatedBefore).toBe(false);
    expect(s.truncatedAfter).toBe(false);
  });

  it("verträgt einen leeren Text", () => {
    const s = extractSnippet("", 0, 0);
    expect(s.text).toBe("");
  });
});

describe("noteBodyPreview", () => {
  const NOTE = `---
verse: "[[1. Mose 49#14]]"
highlight: "ein Esel mit starken Knochen"
---

> [!quote] 1. Mose 49:14 (NWÜ)
> Ịssachar ist ein Esel mit starken Knochen.

Kein Schimpfwort. Der Esel war das Lasttier schlechthin.
`;

  it("zeigt den eigenen Gedanken", () => {
    expect(noteBodyPreview(NOTE)).toBe(
      "Kein Schimpfwort. Der Esel war das Lasttier schlechthin.",
    );
  });

  it("blendet Frontmatter aus", () => {
    expect(noteBodyPreview(NOTE)).not.toContain("verse:");
    expect(noteBodyPreview(NOTE)).not.toContain("highlight:");
  });

  it("blendet das eingefügte Verszitat aus", () => {
    // The verse sits right beside it in the study pane anyway.
    expect(noteBodyPreview(NOTE)).not.toContain("[!quote]");
    expect(noteBodyPreview(NOTE)).not.toContain("Ịssachar");
  });

  it("gibt bei einer noch leeren Notiz nichts zurück", () => {
    const leer = '---\nverse: "x"\n---\n\n> [!quote] 1. Mose 49:14\n> Text.\n\n';
    expect(noteBodyPreview(leer)).toBe("");
  });

  it("kürzt lange Notizen an der Wortgrenze", () => {
    const lang = `---\nverse: "x"\n---\n\n${"Gedanke ".repeat(200)}`;
    const vorschau = noteBodyPreview(lang, 100);
    expect(vorschau.length).toBeLessThanOrEqual(101);
    expect(vorschau.endsWith("…")).toBe(true);
  });

  it("verträgt eine Notiz ohne Frontmatter", () => {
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
describe("extractSnippet — Windows-Zeilenenden", () => {
  const CRLF = [
    "Erster Absatz, der nichts mit der Sache zu tun hat.",
    "",
    "Hier steht 1Mo 49:14 mitten im Text.",
    "",
    "Dritter Absatz, ebenfalls unbeteiligt.",
  ].join("\r\n");

  it("schneidet den Absatz um die Fundstelle heraus", () => {
    const snippet = extractSnippet(CRLF, CRLF.indexOf("1Mo 49:14"), "1Mo 49:14".length);

    expect(snippet.text).toBe("Hier steht 1Mo 49:14 mitten im Text.");
    expect(snippet.text.slice(snippet.matchStart, snippet.matchEnd)).toBe("1Mo 49:14");
  });

  it("nimmt weder den Absatz davor noch den danach mit", () => {
    const snippet = extractSnippet(CRLF, CRLF.indexOf("1Mo 49:14"), "1Mo 49:14".length);

    expect(snippet.text).not.toContain("Erster Absatz");
    expect(snippet.text).not.toContain("Dritter Absatz");
  });

  it("überspringt auch hier das Frontmatter", () => {
    const withHeader = `---\r\ntags: [x]\r\n---\r\n\r\nSiehe 1Mo 49:14 dazu.`;
    const snippet = extractSnippet(withHeader, withHeader.indexOf("1Mo 49:14"), "1Mo 49:14".length);

    expect(snippet.text).toBe("Siehe 1Mo 49:14 dazu.");
    expect(snippet.text.slice(snippet.matchStart, snippet.matchEnd)).toBe("1Mo 49:14");
  });

  it("kommt mit gemischten Zeilenenden zurecht", () => {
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
describe("markiereFundstelle", () => {
  it("umschliesst genau den Bereich", () => {
    expect(markHit("Siehe 1Mo 49:14 dazu.", 6, 15)).toBe(
      'Siehe <span class="bsc-mention">1Mo 49:14</span> dazu.',
    );
  });

  it("lässt den übrigen Text zeichengenau stehen", () => {
    const text = "Ein **fetter** Absatz mit 1Mo 49:14 und einem Rest.";
    const highlighted = markHit(text, 26, 35);
    expect(highlighted.replace(/<\/?span[^>]*>/g, "")).toBe(text);
  });

  it("rührt einen leeren Bereich nicht an", () => {
    // A hit in the frontmatter yields 0/0 — there is nothing to highlight
    // there, and an empty span at the start of the text would be noise.
    expect(markHit("Irgendein Absatz.", 0, 0)).toBe("Irgendein Absatz.");
  });

  it("rührt Bereiche ausserhalb des Textes nicht an", () => {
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
describe("extractSnippet — Aufwand", () => {
  const absatz =
    "Der Bruder erklärte, dass Jehova die Seinen nicht verlässt, und verwies " +
    "dabei auf Jes 40:8 sowie auf weitere Stellen im Text.\n\n";

  function miss(mb: number): { duration: number; refs: number } {
    const text = absatz.repeat(Math.round((mb * 1_000_000) / absatz.length));
    const refs: number[] = [];
    for (let i = 0; i < text.length; i += absatz.length) refs.push(i + 90);

    const begonnen = performance.now();
    for (const s of refs) extractSnippet(text, s, 9);
    return { duration: performance.now() - begonnen, refs: refs.length };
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
  it("bleibt bei einer Datei von 1 MB weit unter einer Viertelsekunde", () => {
    miss(0.25); // warmlaufen
    const { duration, refs } = miss(1);
    expect(duration, `${refs} Auszüge aus 1 MB in ${duration.toFixed(0)} ms`).toBeLessThan(250);
  }, 120000);

  it("findet Absatzgrenzen auch in einer Datei mit CRLF", () => {
    const text = "Erster Absatz.\r\n\r\nZweiter mit 1Mo 49:14 darin.\r\n\r\nDritter Absatz.";
    const snippet = extractSnippet(text, text.indexOf("1Mo"), 9);
    expect(snippet.text).toBe("Zweiter mit 1Mo 49:14 darin.");
    expect(snippet.text.slice(snippet.matchStart, snippet.matchEnd)).toBe("1Mo 49:14");
  });
});
