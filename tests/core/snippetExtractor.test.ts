import { describe, it, expect } from "vitest";
import {
  extractSnippet,
  frontmatterLength,
  markiereFundstelle,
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
    const fuellung = "Wort ".repeat(200);
    const text = `${fuellung}[[1. Mose 49#14]]${fuellung}`;
    const s = extractSnippet(text, fuellung.length, 17, 120);

    expect(s.text.length).toBeLessThanOrEqual(140);
    expect(s.truncatedBefore).toBe(true);
    expect(s.truncatedAfter).toBe(true);
    // Und die Bibelstelle ist trotzdem noch zu sehen.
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
  const NOTIZ = `---
verse: "[[1. Mose 49#14]]"
highlight: "ein Esel mit starken Knochen"
---

> [!quote] 1. Mose 49:14 (NWÜ)
> Ịssachar ist ein Esel mit starken Knochen.

Kein Schimpfwort. Der Esel war das Lasttier schlechthin.
`;

  it("zeigt den eigenen Gedanken", () => {
    expect(noteBodyPreview(NOTIZ)).toBe(
      "Kein Schimpfwort. Der Esel war das Lasttier schlechthin.",
    );
  });

  it("blendet Frontmatter aus", () => {
    expect(noteBodyPreview(NOTIZ)).not.toContain("verse:");
    expect(noteBodyPreview(NOTIZ)).not.toContain("highlight:");
  });

  it("blendet das eingefügte Verszitat aus", () => {
    // Der Vers steht im Studienbereich ohnehin direkt daneben.
    expect(noteBodyPreview(NOTIZ)).not.toContain("[!quote]");
    expect(noteBodyPreview(NOTIZ)).not.toContain("Ịssachar");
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
 * Notizen mit Windows-Zeilenenden.
 *
 * Zwischen zwei Absätzen steht dort `\r\n\r\n`; darin kommt `\n\n` nicht
 * vor. Die Absatzsuche griff deshalb nie, der Auszug umfasste die ganze Datei
 * und wurde stumpf um die Fundstelle herum beschnitten — quer über
 * Absatzgrenzen hinweg.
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
    const mitKopf = `---\r\ntags: [x]\r\n---\r\n\r\nSiehe 1Mo 49:14 dazu.`;
    const snippet = extractSnippet(mitKopf, mitKopf.indexOf("1Mo 49:14"), "1Mo 49:14".length);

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
 * Die Hervorhebung wandert in den Quelltext, weil der Auszug gerendert wird.
 *
 * Vorher wurde der Auszug als Rohtext in fünf Spans zerlegt, und deshalb stand
 * `![[1. Mose 1#1-3]]` wörtlich in der Karte. Jetzt geht er durch den
 * Markdown-Renderer — die Zeichenpositionen überleben das nicht, also muss die
 * Markierung before hinein.
 */
describe("markiereFundstelle", () => {
  it("umschliesst genau den Bereich", () => {
    expect(markiereFundstelle("Siehe 1Mo 49:14 dazu.", 6, 15)).toBe(
      'Siehe <span class="bsc-mention">1Mo 49:14</span> dazu.',
    );
  });

  it("lässt den übrigen Text zeichengenau stehen", () => {
    const text = "Ein **fetter** Absatz mit 1Mo 49:14 und einem Rest.";
    const highlighted = markiereFundstelle(text, 26, 35);
    expect(highlighted.replace(/<\/?span[^>]*>/g, "")).toBe(text);
  });

  it("rührt einen leeren Bereich nicht an", () => {
    // Eine Fundstelle in der Frontmatter liefert 0/0 — dort gibt es nichts
    // hervorzuheben, und ein leeres Span am Textanfang wäre nur Rauschen.
    expect(markiereFundstelle("Irgendein Absatz.", 0, 0)).toBe("Irgendein Absatz.");
  });

  it("rührt Bereiche ausserhalb des Textes nicht an", () => {
    expect(markiereFundstelle("kurz", 2, 99)).toBe("kurz");
    expect(markiereFundstelle("kurz", -1, 2)).toBe("kurz");
  });
});

/*
 * Der Auszug wird je Fundstelle geholt — also darf er die Datei nicht je
 * Fundstelle durchsuchen.
 *
 * Hier stand einmal `lastIndexOf("\r\n\r\n", offset)` neben
 * `lastIndexOf("\n\n", offset)`, damit auch Dateien mit CRLF ihre Absätze
 * bekommen. In einer gewöhnlichen LF-Datei kommt `\r\n\r\n` aber nirgends vor,
 * und beide Suchen liefen dann über die ganze Datei — einmal rückwärts, einmal
 * vorwärts, je Fundstelle. Gemessen an einer erfundenen, aber nicht unmöglichen
 * Datei: 0,5 MB 504 ms · 1 MB 1975 ms · 2 MB 8163 ms · 4 MB 32 091 ms. Eine
 * Verdopplung kostete das Vierfache.
 *
 * `findMentions` hatte dasselbe Quadrat eine Schicht tiefer schon abgelegt —
 * hier stand es unangetastet weiter, und `indexFileInto` gibt innerhalb einer
 * Datei nicht nach: die Oberfläche stand still, beim Start und nach jedem
 * Speichern derselben Datei erneut.
 */
describe("extractSnippet — Aufwand", () => {
  const absatz =
    "Der Bruder erklärte, dass Jehova die Seinen nicht verlässt, und verwies " +
    "dabei auf Jes 40:8 sowie auf weitere Stellen im Text.\n\n";

  function miss(mb: number): { dauer: number; stellen: number } {
    const text = absatz.repeat(Math.round((mb * 1_000_000) / absatz.length));
    const stellen: number[] = [];
    for (let i = 0; i < text.length; i += absatz.length) stellen.push(i + 90);

    const begonnen = performance.now();
    for (const s of stellen) extractSnippet(text, s, 9);
    return { dauer: performance.now() - begonnen, stellen: stellen.length };
  }

  /*
   * Eine absolute Schranke, kein Wachstumsverhältnis.
   *
   * Ein Verhältnis wäre hier stumpf: quadratisch kostet die doppelte Datei das
   * Vierfache, und jede Schranke, die gegen Rauschen bestehen soll, liegt schon
   * darüber. Genau daran ist der erste Anlauf dieses Tests gescheitert — er war
   * grün, während der Fehler wieder drinstand.
   *
   * Die Zahlen liegen weit genug auseinander, dass eine feste Grenze trägt:
   * mit dem Quadrat 1975 ms, ohne es 2 ms. Alles unter einer Viertelsekunde
   * ist gesund, und die Grenze hat gegen die gesunde Fassung das Hundertfache
   * an Luft — für eine langsame oder ausgelastete Maschine reicht das.
   */
  it("bleibt bei einer Datei von 1 MB weit unter einer Viertelsekunde", () => {
    miss(0.25); // warmlaufen
    const { dauer, stellen } = miss(1);
    expect(dauer, `${stellen} Auszüge aus 1 MB in ${dauer.toFixed(0)} ms`).toBeLessThan(250);
  }, 120000);

  it("findet Absatzgrenzen auch in einer Datei mit CRLF", () => {
    const text = "Erster Absatz.\r\n\r\nZweiter mit 1Mo 49:14 darin.\r\n\r\nDritter Absatz.";
    const snippet = extractSnippet(text, text.indexOf("1Mo"), 9);
    expect(snippet.text).toBe("Zweiter mit 1Mo 49:14 darin.");
    expect(snippet.text.slice(snippet.matchStart, snippet.matchEnd)).toBe("1Mo 49:14");
  });
});
