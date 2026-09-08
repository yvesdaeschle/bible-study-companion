import { describe, it, expect } from "vitest";
import { extractSnippet, frontmatterLength, noteBodyPreview } from "./snippetExtractor";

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
  const laenge = "[[1. Mose 49#15]]".length;

  it("liefert den Absatz um die Fundstelle", () => {
    const s = extractSnippet(DOKUMENT, offset, laenge);
    expect(s.text).toBe(
      "Das zeigt sich in [[1. Mose 49#15]], wo es heisst, dass er bereit war.",
    );
  });

  it("nimmt weder Frontmatter noch Nachbarabsätze mit", () => {
    const s = extractSnippet(DOKUMENT, offset, laenge);
    expect(s.text).not.toContain("tags:");
    expect(s.text).not.toContain("Erster Absatz");
    expect(s.text).not.toContain("Letzter Absatz");
  });

  it("zeigt mit den Positionen auf die Bibelstelle", () => {
    const s = extractSnippet(DOKUMENT, offset, laenge);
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
    const s = extractSnippet(DOKUMENT, offset, laenge);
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
    const auszug = extractSnippet(CRLF, CRLF.indexOf("1Mo 49:14"), "1Mo 49:14".length);

    expect(auszug.text).toBe("Hier steht 1Mo 49:14 mitten im Text.");
    expect(auszug.text.slice(auszug.matchStart, auszug.matchEnd)).toBe("1Mo 49:14");
  });

  it("nimmt weder den Absatz davor noch den danach mit", () => {
    const auszug = extractSnippet(CRLF, CRLF.indexOf("1Mo 49:14"), "1Mo 49:14".length);

    expect(auszug.text).not.toContain("Erster Absatz");
    expect(auszug.text).not.toContain("Dritter Absatz");
  });

  it("überspringt auch hier das Frontmatter", () => {
    const mitKopf = `---\r\ntags: [x]\r\n---\r\n\r\nSiehe 1Mo 49:14 dazu.`;
    const auszug = extractSnippet(mitKopf, mitKopf.indexOf("1Mo 49:14"), "1Mo 49:14".length);

    expect(auszug.text).toBe("Siehe 1Mo 49:14 dazu.");
    expect(auszug.text.slice(auszug.matchStart, auszug.matchEnd)).toBe("1Mo 49:14");
  });

  it("kommt mit gemischten Zeilenenden zurecht", () => {
    const gemischt = "Absatz eins.\n\nHier 1Mo 49:14 drin.\r\n\r\nAbsatz drei.";
    const auszug = extractSnippet(gemischt, gemischt.indexOf("1Mo 49:14"), "1Mo 49:14".length);

    expect(auszug.text).toBe("Hier 1Mo 49:14 drin.");
  });
});
