import { describe, it, expect } from "vitest";
import { changeVerseHighlight } from "../obsidian/highlightWriter";
import { highlightWholeVerse } from "../core/highlightOps";
import { BIBLE_BOOKS } from "../data/bibleBooks";
import { TFile } from "obsidian";

/**
 * Nebenläufigkeit der Adapter.
 *
 * Diese Fälle liessen sich mit dem obsidianfreien Kern allein nicht prüfen —
 * sie entstehen erst daraus, *wann* die Adapter etwas tun. Jeder von ihnen
 * hat einmal echten Schaden angerichtet.
 */

const PFAD = "Resources/Bibel/01 1. Mose/1. Mose 49.md";

function vault(startInhalt: string, leseVerzoegerung = 5) {
  let inhalt = startInhalt;
  const datei = new TFile();
  datei.path = PFAD;
  return {
    aktuell: () => inhalt,
    app: {
      vault: {
        getAbstractFileByPath: (p: string) => (p.normalize("NFC") === PFAD ? datei : null),
        // Ein echter Lesevorgang liefert den Stand von dem Moment, in dem er beginnt.
        read: () => { const stand = inhalt; return new Promise<string>((r) => setTimeout(() => r(stand), leseVerzoegerung)); },
        modify: (_f: unknown, neu: string) => {
          inhalt = neu;
          return Promise.resolve();
        },
        // So verhält sich Obsidians vault.process: der Rückruf sieht den
        // aktuellen Stand, und zwischen Lesen und Schreiben kommt nichts dazwischen.
        process: async (_f: unknown, fn: (d: string) => string) => {
          await new Promise((r) => setTimeout(r, leseVerzoegerung));
          const neu = fn(inhalt);
          inhalt = neu;
          return neu;
        },
      },
    } as any,
  };
}

const start = `# 1. Mose 49\n\n***\n\n###### 14\nVers vierzehn.\n\n###### 15\nVers fuenfzehn.\n`;

describe("changeVerseHighlight — verlorene Änderung", () => {
  it("zwei Klicks kurz hintereinander: die erste Markierung verschwindet", async () => {
    const v = vault(start);
    // Der Nutzer markiert Vers 14 gelb und sofort danach Vers 15 grün.
    await Promise.all([
      changeVerseHighlight(v.app, BIBLE_BOOKS[0], 49, 14, "Resources/Bibel", (t) =>
        highlightWholeVerse(t, "gelb"),
      ),
      changeVerseHighlight(v.app, BIBLE_BOOKS[0], 49, 15, "Resources/Bibel", (t) =>
        highlightWholeVerse(t, "gruen"),
      ),
    ]);
    console.log("Datei danach:\n" + v.aktuell());
    expect(v.aktuell()).toContain("🟡");
    expect(v.aktuell()).toContain("🟢");
  });

  it("fremde Änderung zwischen Lesen und Schreiben wird überschrieben", async () => {
    const v = vault(start, 20);
    const lauf = changeVerseHighlight(v.app, BIBLE_BOOKS[0], 49, 14, "Resources/Bibel", (t) =>
      highlightWholeVerse(t, "gelb"),
    );
    // Während der Lesevorgang läuft: Syncthing / ein offener Editor schreibt.
    await new Promise((r) => setTimeout(r, 5));
    await v.app.vault.modify(null, start.replace("Vers fuenfzehn.", "VON AUSSEN GEAENDERT"));
    await lauf;
    console.log("Datei danach:\n" + v.aktuell());
    expect(v.aktuell()).toContain("VON AUSSEN GEAENDERT");
  });
});
