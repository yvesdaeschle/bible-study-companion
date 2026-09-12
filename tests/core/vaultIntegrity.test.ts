import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { chapterPath, pathVariants } from "../../src/core/pathResolver";
import { parseChapter, lastVerseNumber } from "../../src/core/chapterParser";
import { plain } from "../../src/core/highlightCodec";
import { applyHighlight, removeHighlight, replaceVerseText } from "../../src/core/highlightOps";
import { HIGHLIGHT_COLORS } from "../../src/core/types";
import { neueMarkierungsNummer, schonMarkiert } from "../__tests__/support/highlights";

/**
 * Prüft die Annahmen des Kerns gegen den echten Vault.
 *
 * Alle anderen Tests arbeiten mit erfundenen Beispielen und können deshalb
 * nur bestätigen, dass der Code tut, was ich mir gedacht habe. Dieser hier
 * prüft, ob das Gedachte mit der Wirklichkeit übereinstimmt — genau daran ist
 * im Prototyp der Sonderfall der Einkapitel-Bücher aufgefallen.
 *
 * Ohne Vault überspringt er sich, damit die Suite anderswo lauffähig bleibt.
 * Anderer Ort: VAULT_PATH=/pfad/zum/vault npm test
 */

const VAULT = process.env.VAULT_PATH ?? "/Users/yves/Documents/Notes";
const BIBELORDNER = join(VAULT, "Resources/Bibel");
const vorhanden = existsSync(BIBELORDNER);

/** Liest eine Vault-Datei und probiert dabei beide Unicode-Schreibweisen. */
function leseVaultDatei(relativerPfad: string): string | null {
  for (const variante of pathVariants(relativerPfad)) {
    const absolut = join(VAULT, variante);
    if (existsSync(absolut)) return readFileSync(absolut, "utf8");
  }
  return null;
}

describe.skipIf(!vorhanden)("Kern gegen echten Vault", () => {
  it("findet den Bibelordner", () => {
    expect(vorhanden, `${BIBELORDNER} nicht gefunden`).toBe(true);
  });

  it("löst für alle 66 Bücher das erste Kapitel auf", () => {
    const fehlend = BIBLE_BOOKS.filter((b) => leseVaultDatei(chapterPath(b, 1)) === null).map(
      (b) => `${b.number} ${b.name} → ${chapterPath(b, 1)}`,
    );
    expect(fehlend, "Diese Bücher sind über den aufgelösten Pfad nicht erreichbar").toEqual([]);
  });

  it("löst jedes einzelne der 1189 Kapitel auf", () => {
    const fehlend: string[] = [];
    for (const b of BIBLE_BOOKS) {
      for (let k = 1; k <= b.chapters; k++) {
        if (leseVaultDatei(chapterPath(b, k)) === null) fehlend.push(`${b.name} ${k}`);
      }
    }
    expect(fehlend.slice(0, 20), `${fehlend.length} Kapitel fehlen`).toEqual([]);
  });

  it("erreicht Einkapitel-Bücher über die Datei ohne Kapitelnummer", () => {
    for (const b of BIBLE_BOOKS.filter((x) => x.chapters === 1)) {
      const pfad = chapterPath(b, 1);
      expect(pfad, b.name).toBe(`Resources/Bibel/${b.folder}/${b.name}.md`);
      expect(leseVaultDatei(pfad), `${b.name} nicht lesbar`).not.toBeNull();
    }
  });

  it("erreicht Bücher mit Umlaut im Namen", () => {
    // Der Vault legt sie in NFD ab; ein reiner NFC-Pfad allein träfe nichts.
    const mitUmlaut = BIBLE_BOOKS.filter((b) => /[äöüÄÖÜ]/.test(b.name));
    expect(mitUmlaut.length).toBeGreaterThanOrEqual(5);
    for (const b of mitUmlaut) {
      expect(leseVaultDatei(chapterPath(b, 1)), b.name).not.toBeNull();
    }
  });
});

describe.skipIf(!vorhanden)("Kapitelparser gegen echte Dateien", () => {
  it("liest 1. Mose 49 mit 33 Versen", () => {
    const inhalt = leseVaultDatei(chapterPath(BIBLE_BOOKS[0], 49))!;
    const kapitel = parseChapter(inhalt);
    expect(kapitel.verses).toHaveLength(33);
    expect(lastVerseNumber(kapitel)).toBe(33);
  });

  it("liest den bekannten Wortlaut von 1. Mose 49:14", () => {
    const inhalt = leseVaultDatei(chapterPath(BIBLE_BOOKS[0], 49))!;
    const vers = parseChapter(inhalt).byNumber.get(14);
    expect(plain(vers?.text ?? "")).toBe(
      "Ịssachar ist ein Esel mit starken Knochen, der sich zwischen den beiden Satteltaschen hinlegt.",
    );
  });

  it("findet in jedem geprüften Kapitel lückenlos Vers 1 bis n", () => {
    const stichprobe = [
      [1, 1],
      [1, 49],
      [19, 23],
      [40, 24],
      [43, 3],
      [66, 22],
    ] as const;

    const fehler: string[] = [];
    for (const [buchNr, kapitelNr] of stichprobe) {
      const buch = BIBLE_BOOKS[buchNr - 1];
      const inhalt = leseVaultDatei(chapterPath(buch, kapitelNr));
      if (inhalt === null) {
        fehler.push(`${buch.name} ${kapitelNr}: Datei fehlt`);
        continue;
      }
      const kapitel = parseChapter(inhalt);
      const nummern = kapitel.verses.map((v) => v.number);
      const erwartet = [...Array(nummern.length)].map((_, i) => i + 1);
      if (JSON.stringify(nummern) !== JSON.stringify(erwartet)) {
        fehler.push(`${buch.name} ${kapitelNr}: ${nummern.slice(0, 5).join(",")}…`);
      }
    }
    expect(fehler).toEqual([]);
  });

  it("liefert für jedes Kapitel mindestens einen Vers", () => {
    const leer: string[] = [];
    for (const b of BIBLE_BOOKS) {
      for (let k = 1; k <= b.chapters; k++) {
        const inhalt = leseVaultDatei(chapterPath(b, k));
        if (inhalt === null) continue;
        if (parseChapter(inhalt).verses.length === 0) leer.push(`${b.name} ${k}`);
      }
    }
    expect(leer.slice(0, 20), `${leer.length} Kapitel ohne erkannten Vers`).toEqual([]);
  });
});

describe.skipIf(!vorhanden)("Markierungen gegen echte Verse", () => {
  it("stellt jeden Vers von 1. Mose 49 zeichengenau wieder her", () => {
    // Der gefährlichste Weg des Plugins, gegen echten Text geprüft:
    // markieren, wieder entfernen, Original muss zurückkommen.
    const inhalt = leseVaultDatei(chapterPath(BIBLE_BOOKS[0], 49))!;
    const kapitel = parseChapter(inhalt);
    const fehler: string[] = [];

    for (const vers of kapitel.verses) {
      /*
       * Gesucht wird im *Klartext*, nicht im Markdown.
       *
       * `applyHighlight` rechnet in Klartextpositionen. Solange der
       * Bibelordner unmarkiert war, fielen beide zusammen; sobald ein `==`
       * im Vers steht, verschiebt jede Auszeichnung die Markdown-Position
       * gegen die Klartextposition, und die Markierung landete daneben.
       */
      const klartext = plain(vers.text);
      const woerter = klartext.split(" ");
      if (woerter.length < 3) continue;
      const ausschnitt = woerter.slice(1, 3).join(" ");
      const von = klartext.indexOf(ausschnitt);

      const gesetzt = applyHighlight(vers.text, von, von + ausschnitt.length, "rot");
      if (!gesetzt.ok) {
        // Überschneidet die Auswahl eine bestehende Markierung, ist die
        // Ablehnung richtig — das ist kein Fehler.
        if (!schonMarkiert(vers.text)) fehler.push(`V${vers.number}: ${gesetzt.reason}`);
        continue;
      }
      const zurueck = removeHighlight(gesetzt.markdown, neueMarkierungsNummer(vers.text, von));
      if (!zurueck.ok || zurueck.markdown !== vers.text) {
        fehler.push(`V${vers.number}: nicht wiederhergestellt`);
      }
    }

    expect(kapitel.verses.length).toBe(33);
    expect(fehler).toEqual([]);
  });

  it("lässt beim Schreiben in die Kapiteldatei alles Übrige unberührt", () => {
    const inhalt = leseVaultDatei(chapterPath(BIBLE_BOOKS[0], 49))!;
    const kapitel = parseChapter(inhalt);
    const vers = kapitel.byNumber.get(14)!;

    const gesetzt = applyHighlight(vers.text, 13, 41, "rot");
    expect(gesetzt.ok).toBe(true);
    if (!gesetzt.ok) return;

    const neu = replaceVerseText(inhalt, vers.textStart, vers.textEnd, gesetzt.markdown);

    // Alles vor und nach dem Vers ist identisch geblieben.
    expect(neu.slice(0, vers.textStart)).toBe(inhalt.slice(0, vers.textStart));
    expect(neu.slice(vers.textStart + gesetzt.markdown.length)).toBe(inhalt.slice(vers.textEnd));

    // Und die Datei bleibt lesbar: gleiche Verse, gleicher Klartext.
    const wieder = parseChapter(neu);
    expect(wieder.verses.map((v) => v.number)).toEqual(kapitel.verses.map((v) => v.number));
    expect(plain(wieder.byNumber.get(14)!.text)).toBe(vers.text);
  });

  it("überlebt alle sechs Farben auf echtem Text", () => {
    const inhalt = leseVaultDatei(chapterPath(BIBLE_BOOKS[39], 24))!;
    const vers = parseChapter(inhalt).byNumber.get(14)!;
    for (const farbe of HIGHLIGHT_COLORS) {
      const gesetzt = applyHighlight(vers.text, 0, 10, farbe);
      expect(gesetzt.ok, farbe).toBe(true);
      if (!gesetzt.ok) continue;
      const zurueck = removeHighlight(gesetzt.markdown, 0);
      expect(zurueck.ok && zurueck.markdown, farbe).toBe(vers.text);
    }
  });
});
