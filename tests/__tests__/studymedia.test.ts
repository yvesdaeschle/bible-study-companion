import { describe, it, expect } from "vitest";
import { TFile, TFolder } from "obsidian";
import { StudyMedia } from "../../src/views/StudyMedia";
import { mergeSettings } from "../../src/core/settings";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import type { MediaHit } from "../../src/indexers/MediaIndexManager";

/**
 * Two sources come reassemble in the media area — the media index and embeds
 * already sitting in a verse note. Merging and deduplicating them used to sit
 * in the middle of the study pane and was reachable by no test on its own;
 * only as a class of its own can it be checked without drawing the whole pane.
 */

const TARGET = { book: BIBLE_BOOKS[0], chapter: 49, verse: 14 };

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
    resolve: (reference2: string) =>
      reference2.includes("fehlt") ? null : file(`Resources/Files/${reference2.split("/").pop()}`),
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
  it("returns the index's entries unchanged", async () => {
    const m = area({}, [fromIndex("Resources/Files/karte.png")]);

    expect(await m.collect(TARGET)).toEqual([fromIndex("Resources/Files/karte.png")]);
  });

  it("returns an empty list when the index has no entries", async () => {
    const m = area({}, []);

    expect(await m.collect(TARGET)).toEqual([]);
  });
});

/*
 * Dragging a file from outside onto the media area.
 *
 * `fetchIntoVault` wrote beside the media index with `vault.createBinary` —
 * without calling `ensureFolder` first. On a fresh vault where
 * `_System/Bibel/` does not yet exist, the *first* drag and drop
 * failed, and so did the second attempt: `fetchIntoVault` runs before
 * `linkMedium`, which would have created the folder.
 */
describe("StudyMedia — dropping a file from outside", () => {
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

  it("creates the folder when it does not exist yet", async () => {
    const v = buildApp([]);
    const created = await (area(v.app) as any).fetchIntoVault(file());

    expect(created, "the file landed in the vault").not.toBeNull();
    expect(v.folder.has("_System/Medien")).toBe(true);
    expect([...v.created.keys()]).toEqual(["_System/Medien/Gebiet Issachar.png"]);
  });

  it("still does not overwrite what is there", async () => {
    const v = buildApp(["_System/Medien"]);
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
      "_System/Medien/Gebiet Issachar.png",
      "_System/Medien/Gebiet Issachar (2).png",
    ]);
  });
});

/*
 * Unlinking — what the card does with the three answers of the index.
 *
 * `remove` used to answer only true or false, and false meant three things:
 * already gone, could not be done, and index not found. The card treated all of
 * them as „do nothing and say nothing“.
 */
describe("StudyMedia — unlinking", () => {
  type Outcome = "removed" | "absent" | "unsafe";

  function build(outcome: Outcome) {
    const trashed: string[] = [];
    const removedFrom: number[] = [];
    let changed = 0;
    const app: any = {
      vault: { getResourcePath: () => "" },
      // What Obsidian's own delete uses: it follows the user's setting.
      fileManager: {
        trashFile: async (f: TFile) => {
          trashed.push(f.path);
        },
      },
    };
    const media: any = {
      versesOf: () => [],
      remove: async (_b: unknown, _c: number, verse: number) => {
        removedFrom.push(verse);
        return outcome;
      },
      forVerse: () => [],
      resolve: () => null,
    };
    const m = new StudyMedia(app, () => mergeSettings(undefined), media, async () => {
      changed++;
    });
    return { m, trashed, removedFrom, changed: () => changed };
  }

  const hit = (path: string, extra: Partial<MediaHit> = {}): MediaHit => ({
    file: path,
    kind: "image",
    resolved: file(path),
    source: "index",
    ...extra,
  });

  const notices = () => ((globalThis as any).__notices ?? []) as string[];
  const reset = () => {
    (globalThis as any).__notices = [];
    (globalThis as any).__openModals = [];
  };

  it("leaves the file alone and the card standing when the entry could not be removed", async () => {
    reset();
    const v = build("unsafe");

    await (v.m as any).unlink(hit("Resources/Files/karte.png"), TARGET, "Karte", "delete");

    expect(v.trashed, "the file is not deleted behind a link that is still there").toEqual([]);
    expect(v.changed(), "nothing to redraw").toBe(0);
    expect(notices().join(" ")).not.toContain("aufgehoben");
  });

  it("counts an entry that is already gone as done", async () => {
    reset();
    const v = build("absent");

    await (v.m as any).unlink(hit("Resources/Files/karte.png"), TARGET, "Karte", "delete");

    expect(v.trashed).toEqual(["Resources/Files/karte.png"]);
    expect(v.changed()).toBe(1);
  });

  it("does not name a place the file goes to, since Obsidian's setting decides", async () => {
    reset();
    const v = build("removed");

    await (v.m as any).unlink(hit("Resources/Files/karte.png"), TARGET, "Karte", "delete");

    expect(notices().join(" ")).toContain("Karte");
    expect(notices().join(" ")).not.toContain("Papierkorb");
  });

  it("says so when writing the index or deleting the file fails, instead of losing it in the click (C8)", async () => {
    reset();
    const v = build("removed");
    (v.m as any).media.remove = async () => {
      throw new Error("EACCES: permission denied");
    };
    await (v.m as any).unlink(hit("Resources/Files/karte.png"), TARGET, "Karte", "delete");
    expect(notices().join(" ")).toContain("konnte nicht");
    expect(notices().join(" ")).toContain("keine Schreibrechte");
    expect(v.trashed).toEqual([]);

    reset();
    const w = build("removed");
    (w.m as any).app.fileManager.trashFile = async () => {
      throw new Error("locked");
    };
    await (w.m as any).unlink(hit("Resources/Files/karte.png"), TARGET, "Karte", "delete");
    expect(notices().join(" ")).toContain("„Karte“ ließ sich nicht löschen");
    expect(w.changed(), "the unlinked entry is drawn away anyway").toBe(1);
  });

  it("reports an ordinary unlink", async () => {
    reset();
    const v = build("removed");

    await (v.m as any).unlink(hit("Resources/Files/karte.png"), TARGET, "Karte", "unlink");

    expect(v.trashed).toEqual([]);
    expect(v.changed()).toBe(1);
    expect(notices().join(" ")).toContain("1Mo 49:14 aufgehoben");
  });

  it("unlinks a medium from the verse it is linked to, not from the first of a range", async () => {
    reset();
    const v = build("removed");
    const el = new El();

    // The sidebar shows 1Mo 49:14–16 and tags each hit with its own verse.
    v.m.drawInto(el as any, [hit("Resources/Files/karte.png", { verse: 16 })], TARGET);
    const button = allWithAria(el, "Medium entfernen")[0];
    await (button.onclick as any)({ stopPropagation() {} });
    const modal = ((globalThis as any).__openModals as any[])[0];
    await modal.onAction("unlink");

    expect(v.removedFrom).toEqual([16]);
  });

  it("gives an image its title as alternative text", () => {
    reset();
    const v = build("removed");
    const el = new El();

    v.m.drawInto(el as any, [hit("Resources/Files/karte.png", { title: "Karte des Gebiets" })], TARGET);

    const image = allWithTag(el, "img")[0];
    expect(image.getAttribute("alt")).toBe("Karte des Gebiets");
  });
});

import { El } from "./support/fakedom";

function allWithTag(e: El, tag: string): El[] {
  return [...(e.tag === tag ? [e] : []), ...e.children.flatMap((k) => allWithTag(k, tag))];
}

function allWithAria(e: El, label: string): El[] {
  return [
    ...(e.getAttribute("aria-label") === label ? [e] : []),
    ...e.children.flatMap((k) => allWithAria(k, label)),
  ];
}
