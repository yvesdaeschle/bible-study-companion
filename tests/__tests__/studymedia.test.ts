import { describe, it, expect } from "vitest";
import { TFile, TFolder } from "obsidian";
import { StudyMedia } from "../../src/views/StudyMedia";
import { mergeSettings } from "../../src/core/settings";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import type { MediaHit } from "../../src/indexers/MediaIndexManager";

/**
 * Two sources come together in the media area — the media index and embeds
 * already sitting in a verse note. Merging and deduplicating them used to sit
 * in the middle of the study pane and was reachable by no test on its own;
 * only as a class of its own can it be checked without drawing the whole pane.
 */

const ZIEL = { book: BIBLE_BOOKS[0], chapter: 49, verse: 14 };

function note(path: string): TFile {
  const f = new TFile();
  f.path = path;
  f.basename = path.split("/").pop()!.replace(/\.md$/, "");
  return f;
}

function file(path: string): TFile {
  const f = new TFile();
  f.path = path;
  return f;
}

function area(noteContents: Record<string, string>, imIndex: MediaHit[] = []) {
  const app = {
    vault: { cachedRead: async (f: TFile) => noteContents[f.path] ?? "" },
  } as never;

  const media = {
    forVerse: () => imIndex,
    // This is how Obsidian resolves a reference: the filename is enough.
    resolve: (verweis: string) =>
      verweis.includes("fehlt") ? null : file(`Resources/Files/${verweis.split("/").pop()}`),
  } as never;

  return new StudyMedia(app, () => mergeSettings(undefined), media, async () => {});
}

const fromIndex = (path: string): MediaHit => ({
  file: path,
  kind: "image",
  resolved: file(path),
  source: "index",
});

describe("StudyMedia.sammle", () => {
  it("liefert die Einträge des Index unverändert", async () => {
    const m = area({}, [fromIndex("Resources/Files/karte.png")]);

    expect(await m.sammle(ZIEL)).toEqual([fromIndex("Resources/Files/karte.png")]);
  });

  it("liefert eine leere Liste, wenn der Index keine Einträge hat", async () => {
    const m = area({}, []);

    expect(await m.sammle(ZIEL)).toEqual([]);
  });
});

/*
 * Dragging a file from outside onto the media area.
 *
 * `fetchIntoVault` wrote beside the media index with `vault.createBinary` —
 * without calling `ensureFolder` first. On a fresh vault where
 * `Resources/Bibel/Medien/` does not yet exist, the *first* drag and drop
 * failed, and so did the second attempt: `fetchIntoVault` runs before
 * `linkMedium`, which would have created the folder.
 */
describe("StudyMedia — eine Datei von aussen ablegen", () => {
  function buildApp(existingFolders: string[]) {
    const folder = new Set(existingFolders);
    const created = new Map<string, ArrayBuffer>();
    const app: any = {
      vault: {
        getAbstractFileByPath: (p: string) =>
          folder.has(p) ? Object.assign(new TFolder(), { path: p }) : null,
        createFolder: async (p: string) => {
          folder.add(p);
        },
        createBinary: async (p: string, d: ArrayBuffer) => {
          const parent = p.split("/").slice(0, -1).join("/");
          if (parent && !folder.has(parent)) throw new Error("Folder does not exist.");
          created.set(p, d);
          return Object.assign(new TFile(), { path: p });
        },
      },
      metadataCache: { getFirstLinkpathDest: () => null },
    };
    return { app, folder, created };
  }

  function area(app: unknown) {
    return new StudyMedia(
      app as never,
      () => mergeSettings(undefined),
      { forVerse: () => [], resolve: () => null } as never,
      async () => {},
    );
  }

  const file = () =>
    ({
      name: "Gebiet Issachar.png",
      arrayBuffer: async () => new ArrayBuffer(4),
    }) as unknown as File;

  it("legt den Ordner an, wenn es ihn noch nicht gibt", async () => {
    const v = buildApp([]);
    const created = await (area(v.app) as any).fetchIntoVault(file());

    expect(created, "die Datei ist im Vault gelandet").not.toBeNull();
    expect(v.folder.has("Resources/Bibel/Medien")).toBe(true);
    expect([...v.created.keys()]).toEqual(["Resources/Bibel/Medien/Gebiet Issachar.png"]);
  });

  it("überschreibt Vorhandenes weiterhin nicht", async () => {
    const v = buildApp(["Resources/Bibel/Medien"]);
    const b = area(v.app);
    await (b as any).fetchIntoVault(file());
    // From now on the vault sees the file just created — and the folders still
    // as folders.
    v.app.vault.getAbstractFileByPath = (p: string) => {
      if (v.folder.has(p)) return Object.assign(new TFolder(), { path: p });
      return v.created.has(p) ? Object.assign(new TFile(), { path: p }) : null;
    };
    await (b as any).fetchIntoVault(file());

    expect([...v.created.keys()]).toEqual([
      "Resources/Bibel/Medien/Gebiet Issachar.png",
      "Resources/Bibel/Medien/Gebiet Issachar (2).png",
    ]);
  });
});
