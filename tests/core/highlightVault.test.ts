import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { chapterPath, pathVariants } from "../../src/core/pathResolver";
import { parseChapter } from "../../src/core/chapterParser";
import { applyHighlight, removeHighlight, replaceVerseText, highlightWholeVerse } from "../../src/core/highlightOps";
import { plain, parse, serialize } from "../../src/core/highlightCodec";
import { neueMarkierungsNummer, schonMarkiert } from "../__tests__/support/highlights";

/**
 * Markieren und Entfernen über *jeden* Vers des Vaults.
 *
 * vaultIntegrity.test.ts prüft denselben Weg an einem einzigen Kapitel. Über
 * die ganze Bibel sind es 93 180 Operationen an 31 078 Versen — und sie
 * kosten unter einer Sekunde. Es gibt keinen Grund, sich mit einer Stichprobe
 * zu begnügen, wenn die riskanteste Operation des Plugins so vollständig
 * prüfbar ist.
 *
 * Ohne Vault überspringt sich die Datei; ein anderer Ort geht über
 * VAULT_PATH=/pfad npm test.
 */
const VAULT = process.env.VAULT_PATH ?? "/Users/yves/Documents/Notes";
const vorhanden = existsSync(join(VAULT, "Resources/Bibel"));
function lese(rel: string): string | null {
  for (const v of pathVariants(rel)) { const a = join(VAULT, v); if (existsSync(a)) return readFileSync(a, "utf8"); }
  return null;
}

describe.skipIf(!vorhanden)("Markieren/Entfernen über die ganze Bibel", () => {
  it("stellt jeden Vers zeichengenau wieder her", () => {
    let verse = 0, geprueft = 0, ganzeVerse = 0;
    const fehler: string[] = [];
    const codecFehler: string[] = [];

    for (const b of BIBLE_BOOKS) {
      for (let k = 1; k <= b.chapters; k++) {
        const inhalt = lese(chapterPath(b, k));
        if (inhalt === null) { fehler.push(`${b.name} ${k}: Datei fehlt`); continue; }
        const kap = parseChapter(inhalt);
        for (const v of kap.verses) {
          verse++;
          // 1) Codec-Roundtrip: parse -> serialize muss die Identität sein.
          if (serialize(parse(v.text)) !== v.text) codecFehler.push(`${b.name} ${k}:${v.number}`);

          // 2) Markieren und wieder entfernen an drei Stellen.
          const kt = plain(v.text);
          if (kt.length < 12) continue;
          for (const [von, bis] of [[0, 8], [Math.floor(kt.length / 2), Math.floor(kt.length / 2) + 6], [kt.length - 8, kt.length]] as const) {
            const gesetzt = applyHighlight(v.text, von, bis, "rot");
            if (!gesetzt.ok) continue; // Ablehnung ist erlaubt
            geprueft++;
            // Nicht `0`: liegt im Vers schon eine Markierung vor der neuen,
            // trägt die neue eine höhere Nummer.
            const nummer = neueMarkierungsNummer(v.text, von);
            const zurueck = removeHighlight(gesetzt.markdown, nummer);
            if (!zurueck.ok || zurueck.markdown !== v.text) {
              if (fehler.length < 15) fehler.push(`${b.name} ${k}:${v.number} [${von}-${bis}] → ${JSON.stringify(gesetzt.markdown.slice(0, 90))}`);
            }
            // 3) Und die Datei muss danach noch dieselben Verse haben.
            const neu = replaceVerseText(inhalt, v.textStart, v.textEnd, gesetzt.markdown);
            if (parseChapter(neu).verses.length !== kap.verses.length && fehler.length < 15) {
              fehler.push(`${b.name} ${k}:${v.number}: Verszahl ändert sich beim Schreiben`);
            }
          }
          /*
           * 4) Ganzer Vers markieren -> entfernen.
           *
           * Verglichen wird gegen den *originalen* Verstext, nicht gegen
           * `plain(v.text).trim()`. Der lockere Massstab hätte bestätigt, was
           * `highlightWholeVerse` ohnehin tut — auch dann, wenn das `.trim()`
           * darin Zeichen aus der Bibeldatei entfernt. Über alle 31 078 Verse
           * ist der strenge Massstab erfüllt: es gibt keinen Vers mit
           * Leerraum an den Rändern, keinen mehrzeiligen, keinen mit `==`.
           */
          // Nur für unmarkierte Verse: `highlightWholeVerse` verwirft
          // bestehende Markierungen absichtlich, ein zeichengenaues Zurück
          // gibt es dann nicht.
          const ganz = schonMarkiert(v.text)
            ? ({ ok: false } as const)
            : highlightWholeVerse(v.text, "blau");
          if (ganz.ok) {
            ganzeVerse++;
            const zurueck = removeHighlight(ganz.markdown, 0);
            if ((!zurueck.ok || zurueck.markdown !== v.text) && fehler.length < 15) {
              fehler.push(
                `${b.name} ${k}:${v.number}: ganzer Vers nicht zeichengenau wiederhergestellt`,
              );
            }
          }
        }
      }
    }
    console.log(`Verse: ${verse} · geprüfte Markierungen: ${geprueft} · ganze Verse: ${ganzeVerse}`);
    console.log(`Codec-Roundtrip-Verletzungen: ${codecFehler.length}`, codecFehler.slice(0, 5));
    console.log(`Fehler: ${fehler.length}`, fehler.slice(0, 10));
    expect(fehler).toEqual([]);
    expect(codecFehler).toEqual([]);
  }, 120000);
});
