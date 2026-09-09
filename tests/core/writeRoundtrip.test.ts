import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { existsSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { chapterPath, pathVariants } from "../../src/core/pathResolver";
import { parseChapter } from "../../src/core/chapterParser";
import { applyHighlight, removeHighlight, replaceVerseText } from "../../src/core/highlightOps";
import { plain, COLOR_EMOJI } from "../../src/core/highlightCodec";
import { HIGHLIGHT_COLORS } from "../../src/core/types";

/**
 * Schreibt tatsächlich auf die Platte und liest zurück.
 *
 * Die übrigen Tests bleiben im Arbeitsspeicher. Hier geht es um das, was erst
 * beim Weg durch das Dateisystem schiefgehen kann: die Kodierung. Ein Emoji
 * ist dafür der wahrscheinlichste Kandidat, die Sonderzeichen der
 * Neuen-Welt-Übersetzung (Ịssachar, Sẹbulon) der zweite.
 *
 * Gearbeitet wird auf einer Kopie in einem temporären Ordner — der Vault des
 * Nutzers wird nie beschrieben.
 */

const VAULT = process.env.VAULT_PATH ?? "/Users/yves/Documents/Notes";
const QUELLE = (() => {
  for (const variante of pathVariants(chapterPath(BIBLE_BOOKS[0], 49))) {
    const absolut = join(VAULT, variante);
    if (existsSync(absolut)) return absolut;
  }
  return null;
})();

let arbeitsordner: string;
let kopie: string;

beforeAll(() => {
  if (!QUELLE) return;
  arbeitsordner = mkdtempSync(join(tmpdir(), "bsc-test-"));
  kopie = join(arbeitsordner, "1. Mose 49.md");
  writeFileSync(kopie, readFileSync(QUELLE, "utf8"), "utf8");
});

afterAll(() => {
  if (arbeitsordner) rmSync(arbeitsordner, { recursive: true, force: true });
});

describe.skipIf(!QUELLE)("Schreiben und Zurücklesen über die Platte", () => {
  it("arbeitet auf einer Kopie, nicht am Original", () => {
    expect(kopie).not.toBe(QUELLE);
    expect(kopie).toContain("bsc-test-");
  });

  it("überlebt Markieren, Schreiben, Lesen und Entfernen", () => {
    const original = readFileSync(kopie, "utf8");
    const vers = parseChapter(original).byNumber.get(14)!;
    const wortlaut = vers.text;

    // markieren und schreiben
    const gesetzt = applyHighlight(wortlaut, 13, 41, "rot");
    expect(gesetzt.ok).toBe(true);
    if (!gesetzt.ok) return;
    writeFileSync(kopie, replaceVerseText(original, vers.textStart, vers.textEnd, gesetzt.markdown), "utf8");

    // zurücklesen
    const gelesen = readFileSync(kopie, "utf8");
    const wieder = parseChapter(gelesen).byNumber.get(14)!;
    expect(wieder.text).toBe(gesetzt.markdown);
    expect(wieder.text).toContain(COLOR_EMOJI.rot);
    expect(plain(wieder.text)).toBe(wortlaut);

    // entfernen und wieder schreiben
    const entfernt = removeHighlight(wieder.text, 0);
    expect(entfernt.ok).toBe(true);
    if (!entfernt.ok) return;
    writeFileSync(kopie, replaceVerseText(gelesen, wieder.textStart, wieder.textEnd, entfernt.markdown), "utf8");

    // Die Datei ist Byte für Byte wieder das Original.
    expect(readFileSync(kopie, "utf8")).toBe(original);
  });

  it("erhält das Emoji als einzelnes Zeichen", () => {
    const original = readFileSync(kopie, "utf8");
    const vers = parseChapter(original).byNumber.get(15)!;

    for (const farbe of HIGHLIGHT_COLORS) {
      const gesetzt = applyHighlight(vers.text, 0, 8, farbe);
      if (!gesetzt.ok) throw new Error(gesetzt.reason);
      const pfad = join(arbeitsordner, `probe-${farbe}.md`);
      writeFileSync(pfad, gesetzt.markdown, "utf8");

      const zurueck = readFileSync(pfad, "utf8");
      expect(zurueck, farbe).toBe(gesetzt.markdown);
      // Ein zerbrochenes Surrogatpaar wäre hier zwei Zeichen statt einem.
      const emojis = [...zurueck].filter((z) => z.codePointAt(0)! > 0x1f000);
      expect(emojis, farbe).toHaveLength(1);
      expect(emojis[0], farbe).toBe(COLOR_EMOJI[farbe]);
    }
  });

  it("erhält die Sonderzeichen der Neuen-Welt-Übersetzung", () => {
    const original = readFileSync(kopie, "utf8");
    const vers = parseChapter(original).byNumber.get(14)!;
    expect(vers.text).toContain("Ịssachar");

    const gesetzt = applyHighlight(vers.text, 0, 8, "gruen");
    if (!gesetzt.ok) throw new Error(gesetzt.reason);
    const pfad = join(arbeitsordner, "sonderzeichen.md");
    writeFileSync(pfad, gesetzt.markdown, "utf8");

    const zurueck = readFileSync(pfad, "utf8");
    expect(zurueck).toContain("==🟢 Ịssachar==");
    const entfernt = removeHighlight(zurueck, 0);
    expect(entfernt.ok && entfernt.markdown).toBe(vers.text);
  });

  it("lässt das Original unangetastet", () => {
    // Zum Schluss: die echte Vault-Datei ist unverändert geblieben.
    const jetzt = readFileSync(QUELLE!, "utf8");
    expect(jetzt).not.toContain("==🔴");
    expect(parseChapter(jetzt).verses).toHaveLength(33);
  });
});
