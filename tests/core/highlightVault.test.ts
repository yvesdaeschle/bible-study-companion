import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { chapterPath, pathVariants } from "../../src/core/pathResolver";
import { parseChapter } from "../../src/core/chapterParser";
import { applyHighlight, removeHighlight, replaceVerseText, highlightWholeVerse } from "../../src/core/highlightOps";
import { plain, parse, serialize } from "../../src/core/highlightCodec";
import { newHighlightIndex, schonMarkiert } from "../__tests__/support/highlights";

/**
 * Highlighting and removing across *every* verse in the vault.
 *
 * vaultIntegrity.test.ts checks the same path on a single chapter. Across the
 * whole Bible that is 93 180 operations on 31 078 verses — and they cost under
 * a second. There is no reason to settle for a sample when the plugin's
 * riskiest operation is this completely checkable.
 *
 * Without a vault the file skips itself; another location goes through
 * VAULT_PATH=/path npm test.
 */
const VAULT = process.env.VAULT_PATH ?? "/Users/yves/Documents/Notes";
const existing = existsSync(join(VAULT, "Resources/Bibel"));
function read2(rel: string): string | null {
  for (const v of pathVariants(rel)) { const a = join(VAULT, v); if (existsSync(a)) return readFileSync(a, "utf8"); }
  return null;
}

describe.skipIf(!existing)("Markieren/Entfernen über die ganze Bibel", () => {
  it("stellt jeden Vers zeichengenau wieder her", () => {
    let verse = 0, checked = 0, wholeVerses = 0;
    const error: string[] = [];
    const codecErrors: string[] = [];

    for (const b of BIBLE_BOOKS) {
      for (let k = 1; k <= b.chapters; k++) {
        const content = read2(chapterPath(b, k));
        if (content === null) { error.push(`${b.name} ${k}: Datei fehlt`); continue; }
        const kap = parseChapter(content);
        for (const v of kap.verses) {
          verse++;
          // 1) Codec round trip: parse -> serialize has to be the identity.
          if (serialize(parse(v.text)) !== v.text) codecErrors.push(`${b.name} ${k}:${v.number}`);

          // 2) Highlight and remove again at three places.
          const kt = plain(v.text);
          if (kt.length < 12) continue;
          for (const [from, to] of [[0, 8], [Math.floor(kt.length / 2), Math.floor(kt.length / 2) + 6], [kt.length - 8, kt.length]] as const) {
            const applied = applyHighlight(v.text, from, to, "rot");
            if (!applied.ok) continue; // Ablehnung ist erlaubt
            checked++;
            // Not `0`: if a highlight already lies before the new one in the
            // verse, the new one carries a higher index.
            const num = newHighlightIndex(v.text, from);
            const back = removeHighlight(applied.markdown, num);
            if (!back.ok || back.markdown !== v.text) {
              if (error.length < 15) error.push(`${b.name} ${k}:${v.number} [${from}-${to}] → ${JSON.stringify(applied.markdown.slice(0, 90))}`);
            }
            // 3) And the file has to hold the same verses afterwards.
            const updated = replaceVerseText(content, v.textStart, v.textEnd, applied.markdown);
            if (parseChapter(updated).verses.length !== kap.verses.length && error.length < 15) {
              error.push(`${b.name} ${k}:${v.number}: Verszahl ändert sich beim Schreiben`);
            }
          }
          /*
           * 4) Highlight the whole verse -> remove it.
           *
           * Compared against the *original* verse text, not against
           * `plain(v.text).trim()`. The looser measure would have confirmed
           * what `highlightWholeVerse` does anyway — including when the
           * `.trim()` in it removes characters from the Bible file. Across all
           * 31 078 verses the strict measure holds: there is no verse with
           * whitespace at its edges, none spanning lines, none with `==`.
           */
          // Only for unhighlighted verses: `highlightWholeVerse` discards
          // existing highlights deliberately, so there is no
          // character-for-character way back.
          const whole = schonMarkiert(v.text)
            ? ({ ok: false } as const)
            : highlightWholeVerse(v.text, "blau");
          if (whole.ok) {
            wholeVerses++;
            const back = removeHighlight(whole.markdown, 0);
            if ((!back.ok || back.markdown !== v.text) && error.length < 15) {
              error.push(
                `${b.name} ${k}:${v.number}: ganzer Vers nicht zeichengenau wiederhergestellt`,
              );
            }
          }
        }
      }
    }
    console.log(`Verse: ${verse} · geprüfte Markierungen: ${checked} · ganze Verse: ${wholeVerses}`);
    console.log(`Codec-Roundtrip-Verletzungen: ${codecErrors.length}`, codecErrors.slice(0, 5));
    console.log(`Fehler: ${error.length}`, error.slice(0, 10));
    expect(error).toEqual([]);
    expect(codecErrors).toEqual([]);
  }, 120000);
});
