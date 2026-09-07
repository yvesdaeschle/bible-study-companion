import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { BIBLE_BOOKS } from "../data/bibleBooks";
import { chapterPath, pathVariants } from "./pathResolver";
import { parseChapter, lastVerseNumber } from "./chapterParser";
import { plain } from "./highlightCodec";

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

const VAULT = process.env.VAULT_PATH ?? "/Users/yves/Documents/notes";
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
