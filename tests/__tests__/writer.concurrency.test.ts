import { describe, it, expect } from "vitest";
import { changeVerseHighlight } from "../../src/obsidian/highlightWriter";
import { applyHighlight, highlightWholeVerse, removeHighlight } from "../../src/core/highlightOps";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { TFile } from "obsidian";

/**
 * Nebenläufigkeit der Adapter.
 *
 * Diese Fälle liessen sich mit dem obsidianfreien Kern allein nicht prüfen —
 * sie entstehen erst daraus, *wann* die Adapter etwas tun. Jeder from ihnen
 * hat einmal echten Schaden angerichtet.
 */

const PFAD = "Resources/Bibel/01 1. Mose/1. Mose 49.md";

function vault(startInhalt: string, leseVerzoegerung = 5) {
  let content = startInhalt;
  const file = new TFile();
  file.path = PFAD;
  return {
    current: () => content,
    app: {
      vault: {
        getAbstractFileByPath: (p: string) => (p.normalize("NFC") === PFAD ? file : null),
        // Ein echter Lesevorgang liefert den Stand from dem Moment, in dem er beginnt.
        read: () => { const stand = content; return new Promise<string>((r) => setTimeout(() => r(stand), leseVerzoegerung)); },
        modify: (_f: unknown, updated: string) => {
          content = updated;
          return Promise.resolve();
        },
        // So verhält sich Obsidians vault.process: der Rückruf sieht den
        // aktuellen Stand, und zwischen Lesen und Schreiben kommt nichts dazwischen.
        process: async (_f: unknown, fn: (d: string) => string) => {
          await new Promise((r) => setTimeout(r, leseVerzoegerung));
          const updated = fn(content);
          content = updated;
          return updated;
        },
      },
    } as any,
  };
}

const start = `# 1. Mose 49\n\n***\n\n###### 14\nVers vierzehn.\n\n###### 15\nVers fuenfzehn.\n`;

/** Der Vers, wie ihn eine Ansicht gezeichnet hätte. */
const V14 = "Vers vierzehn.";

describe("changeVerseHighlight — verlorene Änderung", () => {
  it("zwei Klicks kurz hintereinander: die erste Markierung verschwindet", async () => {
    const v = vault(start);
    // Der Nutzer highlighted Vers 14 gelb und sofort danach Vers 15 grün.
    await Promise.all([
      changeVerseHighlight(v.app, BIBLE_BOOKS[0], 49, 14, "Resources/Bibel", "Vers vierzehn.", (t) =>
        highlightWholeVerse(t, "gelb"),
      ),
      changeVerseHighlight(v.app, BIBLE_BOOKS[0], 49, 15, "Resources/Bibel", "Vers fuenfzehn.", (t) =>
        highlightWholeVerse(t, "gruen"),
      ),
    ]);
    console.log("Datei danach:\n" + v.current());
    expect(v.current()).toContain("🟡");
    expect(v.current()).toContain("🟢");
  });

  it("fremde Änderung zwischen Lesen und Schreiben wird überschrieben", async () => {
    const v = vault(start, 20);
    // Geändert wird Vers 15; Vers 14, um den es hier geht, bleibt wie er war.
    const run = changeVerseHighlight(
      v.app,
      BIBLE_BOOKS[0],
      49,
      14,
      "Resources/Bibel",
      "Vers vierzehn.",
      (t) => highlightWholeVerse(t, "gelb"),
    );
    // Während der Lesevorgang läuft: Syncthing / ein offener Editor schreibt.
    await new Promise((r) => setTimeout(r, 5));
    await v.app.vault.modify(null, start.replace("Vers fuenfzehn.", "VON AUSSEN GEAENDERT"));
    await run;
    console.log("Datei danach:\n" + v.current());
    expect(v.current()).toContain("VON AUSSEN GEAENDERT");
  });
});

/**
 * Ein atomares Lesen-Ändern-Schreiben sorgt dafür, dass nichts *verloren*
 * geht. Dass das *Richtige* geschieht, ist eine zweite Frage: die Änderung
 * trägt Positionen und Markierungsnummern aus der gezeichneten Ansicht mit
 * sich, und die gelten nur für genau den Wortlaut, der dort stand.
 */
describe("changeVerseHighlight — veraltete Positionen", () => {
  it("schreibt nicht, wenn der Vers sich seit dem Zeichnen geändert hat", async () => {
    const v = vault(start);

    // Der Nutzer wählt in der gezeichneten Ansicht „vierzehn“ aus: 5–13.
    // Während das Menü offen steht, schreibt die Synchronisation die Datei um.
    v.app.vault.process(null, () => start.replace("Vers vierzehn.", "Und dann: Vers vierzehn."));
    await new Promise((r) => setTimeout(r, 10));

    const success = await changeVerseHighlight(
      v.app, BIBLE_BOOKS[0], 49, 14, "Resources/Bibel", V14,
      (t) => applyHighlight(t, 5, 13, "rot"),
    );

    expect(success).toBe(false);
    expect(v.current(), "keine Markierung an fremdem Text").not.toContain("==");
    expect(v.current()).toContain("Und dann: Vers vierzehn.");
  });

  it("markiert nach wie vor, solange der Vers unverändert ist", async () => {
    const v = vault(start);
    const success = await changeVerseHighlight(
      v.app, BIBLE_BOOKS[0], 49, 14, "Resources/Bibel", V14,
      (t) => applyHighlight(t, 5, 13, "rot"),
    );
    expect(success).toBe(true);
    expect(v.current()).toContain("Vers ==\u{1F534} vierzehn==.");
  });

  it("entfernt die angeklickte Markierung — oder gar keine", async () => {
    // Gezeichnet: eine blaue Markierung, highlightIndex 0.
    const gezeichnet = "Ịssachar ist ein ==\u{1F535} Esel== mit starken Knochen.";
    const file = `# 1. Mose 49\n\n***\n\n###### 14\n${gezeichnet}\n`;
    const v = vault(file);

    // Klick 1 highlighted den Versanfang rot — jetzt ist „Esel“ Nummer 1, nicht 0.
    await changeVerseHighlight(
      v.app, BIBLE_BOOKS[0], 49, 14, "Resources/Bibel", gezeichnet,
      (t) => applyHighlight(t, 0, 8, "rot"),
    );

    // Klick 2 kommt aus dem noch nicht updated gezeichneten DOM: hlIndex 0 = blau.
    const success = await changeVerseHighlight(
      v.app, BIBLE_BOOKS[0], 49, 14, "Resources/Bibel", gezeichnet,
      (t) => removeHighlight(t, 0),
    );

    expect(success, "die veraltete Nummer wird abgelehnt").toBe(false);
    expect(v.current(), "die rote Markierung bleibt stehen").toContain("\u{1F534} Ịssachar");
    expect(v.current(), "die blaue bleibt ebenfalls stehen").toContain("\u{1F535} Esel");
  });
});
