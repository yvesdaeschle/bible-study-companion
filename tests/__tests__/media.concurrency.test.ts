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

const INDEX_PATH = "_System/Medien/medien-index.md";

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
  file.path = INDEX_PATH;
  return {
    vault: {
      getAbstractFileByPath: (p: string) => (p === INDEX_PATH ? file : null),
      // A real read takes time — that is exactly where they overlap.
      cachedRead: () => new Promise<string>((r) => setTimeout(() => r(content), delay)),
    },
    metadataCache: { getFirstLinkpathDest: () => null },
  } as never;
}

describe("MediaIndexManager — concurrency", () => {
  it("two overlapping reload() calls double no entry", async () => {
    const media = new MediaIndexManager(fakeApp(), () => mergeSettings(undefined));

    await Promise.all([media.reload(), media.reload()]);

    expect(media.forVerse(BIBLE_BOOKS[0], 49, 14).length, "entries for the verse").toBe(1);
  });

  it("stays stable across five overlapping runs too", async () => {
    const media = new MediaIndexManager(fakeApp(), () => mergeSettings(undefined));

    await Promise.all([1, 2, 3, 4, 5].map(() => media.reload()));

    expect(media.forVerse(BIBLE_BOOKS[0], 49, 14).length).toBe(1);
  });

  it("still reads a single run in completely", async () => {
    const media = new MediaIndexManager(fakeApp(), () => mergeSettings(undefined));
    await media.reload();

    const match = media.forVerse(BIBLE_BOOKS[0], 49, 14);
    expect(match).toHaveLength(1);
    expect(match[0].file).toBe("Resources/Files/karte.png");
    expect(match[0].kind).toBe("image");
    expect(match[0].source).toBe("index");
  });

  it("empties the index when the index file disappears", async () => {
    const media = new MediaIndexManager(fakeApp(), () => mergeSettings(undefined));
    await media.reload();
    expect(media.forVerse(BIBLE_BOOKS[0], 49, 14)).toHaveLength(1);

    const withoutFile = {
      vault: { getAbstractFileByPath: () => null, cachedRead: async () => "" },
      metadataCache: { getFirstLinkpathDest: () => null },
    } as never;
    const empty = new MediaIndexManager(withoutFile, () => mergeSettings(undefined));
    await empty.reload();
    expect(empty.forVerse(BIBLE_BOOKS[0], 49, 14)).toHaveLength(0);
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
  it("adopts nothing more after disposal", async () => {
    const m = new MediaIndexManager(fakeApp(CONTENT, 20), () => mergeSettings(undefined));

    const running = m.reload();
    m.dispose();
    await running;

    expect(m.forVerse(BIBLE_BOOKS[0], 49, 14)).toEqual([]);
  });

  it("starts no new pass at all after disposal", async () => {
    const m = new MediaIndexManager(fakeApp(CONTENT, 1), () => mergeSettings(undefined));
    m.dispose();

    await m.reload();

    expect(m.forVerse(BIBLE_BOOKS[0], 49, 14)).toEqual([]);
  });

  it("overtaking reload() waits for the latest reload instead of resolving while stale", async () => {
    const file = new TFile();
    file.path = INDEX_PATH;
    const resolvers: Array<(value: string) => void> = [];
    const customApp = {
      vault: {
        getAbstractFileByPath: (p: string) => (p === INDEX_PATH ? file : null),
        cachedRead: () => new Promise<string>((res) => { resolvers.push(res); }),
      },
      metadataCache: { getFirstLinkpathDest: () => null },
    } as never;

    const media = new MediaIndexManager(customApp, () => mergeSettings(undefined));
    const first = media.reload();
    const second = media.reload();
    expect(resolvers).toHaveLength(2);

    // Resolve the first (superseded) reload before the second finishes.
    resolvers[0](CONTENT);
    let firstResolved = false;
    const firstDone = first.then(() => { firstResolved = true; });
    await Promise.resolve();
    await Promise.resolve();
    expect(firstResolved).toBe(false);

    const updated = CONTENT.replace("karte.png", "neu.png");
    resolvers[1](updated);
    await Promise.all([firstDone, second]);

    expect(media.forVerse(BIBLE_BOOKS[0], 49, 14).map((e) => e.file)).toEqual(["Resources/Files/neu.png"]);
  });
});
