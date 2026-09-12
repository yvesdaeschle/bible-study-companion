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
let copy: string;

beforeAll(() => {
  if (!QUELLE) return;
  arbeitsordner = mkdtempSync(join(tmpdir(), "bsc-test-"));
  copy = join(arbeitsordner, "1. Mose 49.md");
  writeFileSync(copy, readFileSync(QUELLE, "utf8"), "utf8");
});

afterAll(() => {
  if (arbeitsordner) rmSync(arbeitsordner, { recursive: true, force: true });
});

describe.skipIf(!QUELLE)("Schreiben und Zurücklesen über die Platte", () => {
  it("arbeitet auf einer Kopie, nicht am Original", () => {
    expect(copy).not.toBe(QUELLE);
    expect(copy).toContain("bsc-test-");
  });

  it("überlebt Markieren, Schreiben, Lesen und Entfernen", () => {
    const original = readFileSync(copy, "utf8");
    const verse = parseChapter(original).byNumber.get(14)!;
    const wortlaut = verse.text;

    // markieren und schreiben
    const applied = applyHighlight(wortlaut, 13, 41, "rot");
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    writeFileSync(copy, replaceVerseText(original, verse.textStart, verse.textEnd, applied.markdown), "utf8");

    // zurücklesen
    const gelesen = readFileSync(copy, "utf8");
    const wieder = parseChapter(gelesen).byNumber.get(14)!;
    expect(wieder.text).toBe(applied.markdown);
    expect(wieder.text).toContain(COLOR_EMOJI.rot);
    expect(plain(wieder.text)).toBe(wortlaut);

    // entfernen und wieder schreiben
    const entfernt = removeHighlight(wieder.text, 0);
    expect(entfernt.ok).toBe(true);
    if (!entfernt.ok) return;
    writeFileSync(copy, replaceVerseText(gelesen, wieder.textStart, wieder.textEnd, entfernt.markdown), "utf8");

    // Die Datei ist Byte für Byte wieder das Original.
    expect(readFileSync(copy, "utf8")).toBe(original);
  });

  it("erhält das Emoji als einzelnes Zeichen", () => {
    const original = readFileSync(copy, "utf8");
    const verse = parseChapter(original).byNumber.get(15)!;

    for (const color of HIGHLIGHT_COLORS) {
      const applied = applyHighlight(verse.text, 0, 8, color);
      if (!applied.ok) throw new Error(applied.reason);
      const path = join(arbeitsordner, `probe-${color}.md`);
      writeFileSync(path, applied.markdown, "utf8");

      const back = readFileSync(path, "utf8");
      expect(back, color).toBe(applied.markdown);
      // Ein zerbrochenes Surrogatpaar wäre hier zwei Zeichen statt einem.
      const emojis = [...back].filter((z) => z.codePointAt(0)! > 0x1f000);
      expect(emojis, color).toHaveLength(1);
      expect(emojis[0], color).toBe(COLOR_EMOJI[color]);
    }
  });

  it("erhält die Sonderzeichen der Neuen-Welt-Übersetzung", () => {
    const original = readFileSync(copy, "utf8");
    const verse = parseChapter(original).byNumber.get(14)!;
    expect(verse.text).toContain("Ịssachar");

    const applied = applyHighlight(verse.text, 0, 8, "gruen");
    if (!applied.ok) throw new Error(applied.reason);
    const path = join(arbeitsordner, "sonderzeichen.md");
    writeFileSync(path, applied.markdown, "utf8");

    const back = readFileSync(path, "utf8");
    expect(back).toContain("==🟢 Ịssachar==");
    const entfernt = removeHighlight(back, 0);
    expect(entfernt.ok && entfernt.markdown).toBe(verse.text);
  });

  it("lässt das Original unangetastet", () => {
    // Zum Schluss: die echte Vault-Datei ist unverändert geblieben.
    const jetzt = readFileSync(QUELLE!, "utf8");
    expect(jetzt).not.toContain("==🔴");
    expect(parseChapter(jetzt).verses).toHaveLength(33);
  });
});
