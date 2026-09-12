import { describe, it, expect } from "vitest";
import { TFile } from "obsidian";
import { MediaIndexManager } from "../../src/indexers/MediaIndexManager";
import { mergeSettings } from "../../src/core/settings";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";

/**
 * Concurrency in the media index.
 *
 * The same trap as in `VaultVerseIndexer.buildAll`, one file later: between
 * `clear()` and the refill sits a read. Two runs overlapping there both
 * emptied and then both appended.
 *
 * The plugin triggered it itself — `linkMedium` reloads after writing, and the
 * same write fires `vault.on("modify")`, on which `main` reloads a second
 * time.
 */

const INDEXPFAD = "Resources/Bibel/Medien/medien-index.md";

const CONTENT = [
  "---",
  "media_attachments:",
  '  "1Mo 49:14":',
  '    - file: "Resources/Files/karte.png"',
  "---",
  "",
].join("\n");

function fakeApp(content = CONTENT, delay = 5) {
  const file = new TFile();
  file.path = INDEXPFAD;
  return {
    vault: {
      getAbstractFileByPath: (p: string) => (p === INDEXPFAD ? file : null),
      // A real read takes time — that is exactly where they overlap.
      cachedRead: () => new Promise<string>((r) => setTimeout(() => r(content), delay)),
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

    const match = media.forVerse(BIBLE_BOOKS[0], 49, 14);
    expect(match).toHaveLength(1);
    expect(match[0].file).toBe("Resources/Files/karte.png");
    expect(match[0].kind).toBe("image");
    expect(match[0].source).toBe("index");
  });

  it("leert den Index, wenn die Indexdatei verschwindet", async () => {
    const media = new MediaIndexManager(fakeApp(), () => mergeSettings(undefined));
    await media.reload();
    expect(media.forVerse(BIBLE_BOOKS[0], 49, 14)).toHaveLength(1);

    const withoutFile = {
      vault: { getAbstractFileByPath: () => null, cachedRead: async () => "" },
      metadataCache: { getFirstLinkpathDest: () => null },
    } as never;
    const leer = new MediaIndexManager(withoutFile, () => mergeSettings(undefined));
    await leer.reload();
    expect(leer.forVerse(BIBLE_BOOKS[0], 49, 14)).toHaveLength(0);
  });
});

/*
 * Disposal.
 *
 * `VaultVerseIndexer.dispose()` has existed since the first review: a load
 * that is in the middle of a file at shutdown reads it to the end and then
 * still enters its results — on a plugin reload it carries on alongside the
 * fresh instance's. The counterpart was missing here, and `main.onunload` tore
 * down only one of the two.
 */
describe("MediaIndexManager — Abschalten", () => {
  it("übernimmt nach dem Abmelden nichts mehr", async () => {
    const m = new MediaIndexManager(fakeApp(CONTENT, 20), () => mergeSettings(undefined));

    const running = m.reload();
    m.dispose();
    await running;

    expect(m.forVerse(BIBLE_BOOKS[0], 49, 14)).toEqual([]);
  });

  it("fängt nach dem Abmelden gar keinen neuen Durchgang mehr an", async () => {
    const m = new MediaIndexManager(fakeApp(CONTENT, 1), () => mergeSettings(undefined));
    m.dispose();

    await m.reload();

    expect(m.forVerse(BIBLE_BOOKS[0], 49, 14)).toEqual([]);
  });
});
