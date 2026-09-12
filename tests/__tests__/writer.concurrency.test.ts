import { describe, it, expect } from "vitest";
import { changeVerseHighlight } from "../../src/obsidian/highlightWriter";
import { applyHighlight, highlightWholeVerse, removeHighlight } from "../../src/core/highlightOps";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { TFile } from "obsidian";

/**
 * Concurrency in the adapters.
 *
 * These cases could not be checked against the Obsidian-free core alone — they
 * arise only from *when* the adapters do something. Every one of them has done
 * real damage at some point.
 */

const PFAD = "Resources/Bibel/01 1. Mose/1. Mose 49.md";

function vault(startContent: string, readDelay = 5) {
  let content = startContent;
  const file = new TFile();
  file.path = PFAD;
  return {
    current: () => content,
    app: {
      vault: {
        getAbstractFileByPath: (p: string) => (p.normalize("NFC") === PFAD ? file : null),
        // A real read returns the state from the moment it begins.
        read: () => { const stand = content; return new Promise<string>((r) => setTimeout(() => r(stand), readDelay)); },
        modify: (_f: unknown, updated: string) => {
          content = updated;
          return Promise.resolve();
        },
        // This is how Obsidian's vault.process behaves: the callback sees the
        // current state, and nothing comes between reading and writing.
        process: async (_f: unknown, fn: (d: string) => string) => {
          await new Promise((r) => setTimeout(r, readDelay));
          const updated = fn(content);
          content = updated;
          return updated;
        },
      },
    } as any,
  };
}

const start = `# 1. Mose 49\n\n***\n\n###### 14\nVers vierzehn.\n\n###### 15\nVers fuenfzehn.\n`;

/** The verse as a view would have drawn it. */
const V14 = "Vers vierzehn.";

describe("changeVerseHighlight — verlorene Änderung", () => {
  it("zwei Klicks kurz hintereinander: die erste Markierung verschwindet", async () => {
    const v = vault(start);
    // The user highlights verse 14 yellow and immediately after verse 15 green.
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
    // Verse 15 is changed; verse 14, the one at stake, stays as it was.
    const run = changeVerseHighlight(
      v.app,
      BIBLE_BOOKS[0],
      49,
      14,
      "Resources/Bibel",
      "Vers vierzehn.",
      (t) => highlightWholeVerse(t, "gelb"),
    );
    // While the read is running: Syncthing / an open editor writes.
    await new Promise((r) => setTimeout(r, 5));
    await v.app.vault.modify(null, start.replace("Vers fuenfzehn.", "VON AUSSEN GEAENDERT"));
    await run;
    console.log("Datei danach:\n" + v.current());
    expect(v.current()).toContain("VON AUSSEN GEAENDERT");
  });
});

/**
 * An atomic read-modify-write ensures nothing is *lost*. Whether the *right*
 * thing happens is a second question: the change carries positions and
 * highlight indices from the drawn view, and those hold only for exactly the
 * wording that stood there.
 */
describe("changeVerseHighlight — veraltete Positionen", () => {
  it("schreibt nicht, wenn der Vers sich seit dem Zeichnen geändert hat", async () => {
    const v = vault(start);

    // In the drawn view the user selects „vierzehn“: 5–13. While the menu is
    // open, sync rewrites the file.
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
    // Drawn: one blue highlight, highlightIndex 0.
    const drawn = "Ịssachar ist ein ==\u{1F535} Esel== mit starken Knochen.";
    const file = `# 1. Mose 49\n\n***\n\n###### 14\n${drawn}\n`;
    const v = vault(file);

    // Click 1 highlights the start of the verse red — „Esel“ is now number 1, not 0.
    await changeVerseHighlight(
      v.app, BIBLE_BOOKS[0], 49, 14, "Resources/Bibel", drawn,
      (t) => applyHighlight(t, 0, 8, "rot"),
    );

    // Click 2 comes from the not-yet-redrawn DOM: hlIndex 0 = blue.
    const success = await changeVerseHighlight(
      v.app, BIBLE_BOOKS[0], 49, 14, "Resources/Bibel", drawn,
      (t) => removeHighlight(t, 0),
    );

    expect(success, "die veraltete Nummer wird abgelehnt").toBe(false);
    expect(v.current(), "die rote Markierung bleibt stehen").toContain("\u{1F534} Ịssachar");
    expect(v.current(), "die blaue bleibt ebenfalls stehen").toContain("\u{1F535} Esel");
  });
});
