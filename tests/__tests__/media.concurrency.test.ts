import { describe, it, expect } from "vitest";
import { TFile } from "obsidian";
import { MediaIndexManager } from "../../src/indexers/MediaIndexManager";
import { mergeSettings } from "../../src/core/settings";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";

/**
 * Nebenläufigkeit des Medien-Index.
 *
 * Dieselbe Falle wie bei `VaultVerseIndexer.buildAll`, nur eine Datei später:
 * zwischen `clear()` und dem Wiederbefüllen liegt ein Lesevorgang. Zwei Läufe,
 * die sich darin überschnitten, leerten beide und hängten dann beide an.
 *
 * Ausgelöst hat das das Plugin selbst — `linkMedium` lädt nach dem Schreiben
 * updated, und derselbe Schreibvorgang feuert `vault.on("modify")`, worauf `main`
 * ein zweites Mal updated lädt.
 */

const INDEXPFAD = "Resources/Bibel/Medien/medien-index.md";

const INHALT = [
  "---",
  "media_attachments:",
  '  "1Mo 49:14":',
  '    - file: "Resources/Files/karte.png"',
  "---",
  "",
].join("\n");

function fakeApp(content = INHALT, verzoegerung = 5) {
  const file = new TFile();
  file.path = INDEXPFAD;
  return {
    vault: {
      getAbstractFileByPath: (p: string) => (p === INDEXPFAD ? file : null),
      // Ein echter Lesevorgang braucht Zeit — genau dort überlappen sie sich.
      cachedRead: () => new Promise<string>((r) => setTimeout(() => r(content), verzoegerung)),
    },
    metadataCache: { getFirstLinkpathDest: () => null },
  } as never;
}

describe("MediaIndexManager — Nebenläufigkeit", () => {
  it("zwei überlappende reload() verdoppeln keinen Eintrag", async () => {
    const media = new MediaIndexManager(fakeApp(), () => mergeSettings(undefined));

    await Promise.all([media.reload(), media.reload()]);

    expect(media.forVerse(BIBLE_BOOKS[0], 49, 14).length, "Einträge zum Vers").toBe(1);
  });

  it("hält auch fünf überlappende Läufe stabil", async () => {
    const media = new MediaIndexManager(fakeApp(), () => mergeSettings(undefined));

    await Promise.all([1, 2, 3, 4, 5].map(() => media.reload()));

    expect(media.forVerse(BIBLE_BOOKS[0], 49, 14).length).toBe(1);
  });

  it("liest einen einzelnen Lauf nach wie vor vollständig ein", async () => {
    const media = new MediaIndexManager(fakeApp(), () => mergeSettings(undefined));
    await media.reload();

    const treffer = media.forVerse(BIBLE_BOOKS[0], 49, 14);
    expect(treffer).toHaveLength(1);
    expect(treffer[0].file).toBe("Resources/Files/karte.png");
    expect(treffer[0].kind).toBe("image");
    expect(treffer[0].source).toBe("index");
  });

  it("leert den Index, wenn die Indexdatei verschwindet", async () => {
    const media = new MediaIndexManager(fakeApp(), () => mergeSettings(undefined));
    await media.reload();
    expect(media.forVerse(BIBLE_BOOKS[0], 49, 14)).toHaveLength(1);

    const ohneDatei = {
      vault: { getAbstractFileByPath: () => null, cachedRead: async () => "" },
      metadataCache: { getFirstLinkpathDest: () => null },
    } as never;
    const leer = new MediaIndexManager(ohneDatei, () => mergeSettings(undefined));
    await leer.reload();
    expect(leer.forVerse(BIBLE_BOOKS[0], 49, 14)).toHaveLength(0);
  });
});

/*
 * Abschalten.
 *
 * `VaultVerseIndexer.dispose()` gibt es seit dem ersten Review: ein
 * Ladevorgang, der beim Abschalten mitten in einer Datei steht, liest sie zu
 * Ende und trägt danach noch ein — beim Neuladen des Plugins läuft er neben
 * dem des frischen Exemplars weiter. Hier fehlte die Entsprechung, und
 * `main.onunload` räumte nur den einen from beiden ab.
 */
describe("MediaIndexManager — Abschalten", () => {
  it("übernimmt nach dem Abmelden nichts mehr", async () => {
    const m = new MediaIndexManager(fakeApp(INHALT, 20), () => mergeSettings(undefined));

    const laeuft = m.reload();
    m.dispose();
    await laeuft;

    expect(m.forVerse(BIBLE_BOOKS[0], 49, 14)).toEqual([]);
  });

  it("fängt nach dem Abmelden gar keinen neuen Durchgang mehr an", async () => {
    const m = new MediaIndexManager(fakeApp(INHALT, 1), () => mergeSettings(undefined));
    m.dispose();

    await m.reload();

    expect(m.forVerse(BIBLE_BOOKS[0], 49, 14)).toEqual([]);
  });
});
