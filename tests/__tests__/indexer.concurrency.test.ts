import { describe, it, expect } from "vitest";
import { TFile } from "obsidian";
import { VaultVerseIndexer } from "../../src/indexers/VaultVerseIndexer";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { mergeSettings } from "../../src/core/settings";

/**
 * Concurrency in the adapters.
 *
 * These cases could not be checked against the Obsidian-free core alone — they
 * arise only from *when* the adapters do something. Every one of them has done
 * real damage at some point.
 */

function fakeApp(specs: { path: string; content: string }[], delay = 1) {
  // Real TFile instances: `processQueue` checks with `instanceof`, and the
  // rename case lives on it staying the same instance.
  const files = specs.map((d) =>
    Object.assign(new TFile(), {
      path: d.path,
      basename: d.path.split("/").pop()!.replace(/\.md$/, ""),
      extension: "md",
    }),
  );
  const contents = new Map(specs.map((d) => [d.path, d.content]));
  const listeners: Record<string, ((...a: any[]) => void)[]> = {};

  return {
    files,
    contents,
    fire: (name: string, ...args: unknown[]) => {
      for (const fn of listeners[name] ?? []) fn(...args);
    },
    app: {
      vault: {
        getMarkdownFiles: () => files,
        getAbstractFileByPath: (p: string) => files.find((f) => f.path === p) ?? null,
        cachedRead: (f: { path: string }) =>
          new Promise<string>((res) =>
            setTimeout(() => res(contents.get(f.path) ?? ""), delay),
          ),
        on: (name: string, fn: (...a: any[]) => void) => {
          (listeners[name] ??= []).push(fn);
          return {};
        },
      },
      metadataCache: { getFileCache: () => null },
    } as any,
  };
}


describe("VaultVerseIndexer — Nebenläufigkeit", () => {
  it("zwei gleichzeitige buildAll() verdoppeln jede Erwähnung", async () => {
    const { app } = fakeApp([
      { path: "Notes/a.md", content: "Siehe 1. Mose 49:14 dazu." },
      { path: "Notes/b.md", content: "Auch [[1. Mose 49#14]] gehört dazu." },
    ]);
    const idx = new VaultVerseIndexer(app, () => mergeSettings(undefined));

    // A single pass: the expected value.
    await idx.buildAll();
    const einfach = idx.countFor(BIBLE_BOOKS[0], 49, 14);

    // Two overlapping passes — onLayoutReady and the debounced rebuild after
    // a settings change, say.
    await Promise.all([idx.buildAll(), idx.buildAll()]);
    const doppelt = idx.countFor(BIBLE_BOOKS[0], 49, 14);

    console.log("einzeln:", einfach, "— überlappend:", doppelt);
    expect(doppelt).toBe(einfach); // schlägt fehl: 4 statt 2
  });
});

/**
 * Obsidian renames the TFile instance in place: the callback receives
 * `(file, oldPath)`, and `file.path` already carries the new path. Comparing
 * against `file.path` while cleaning up finds nothing — the old entry stayed
 * put and the new one was added beside it.
 *
 * The notable part: the debounce path this hangs on had never been entered by
 * any test — it needs `window.setTimeout`, which did not exist in the Node
 * run. support/fakedom.ts has supplied it since.
 */
describe("VaultVerseIndexer — Umbenennen", () => {
  it("zählt eine umbenannte Notiz nicht doppelt", async () => {
    const v = fakeApp([{ path: "Notes/a.md", content: "Siehe 1. Mose 49:14 dazu." }]);
    const idx = new VaultVerseIndexer(v.app, () => mergeSettings(undefined));
    idx.events();
    await idx.buildAll();
    expect(idx.countFor(BIBLE_BOOKS[0], 49, 14)).toBe(1);

    v.contents.set("Notes/b.md", v.contents.get("Notes/a.md")!);
    v.files[0].path = "Notes/b.md";
    v.files[0].basename = "b";
    v.fire("rename", v.files[0], "Notes/a.md");
    await new Promise((r) => setTimeout(r, 700));

    expect(idx.countFor(BIBLE_BOOKS[0], 49, 14), "nach dem Umbenennen").toBe(1);
    expect(idx.mentionsFor(BIBLE_BOOKS[0], 49, 14)[0]?.file.path).toBe("Notes/b.md");
    idx.dispose();
  });

  it("räumt eine gelöschte Notiz vollständig aus dem Index", async () => {
    const v = fakeApp([{ path: "Notes/a.md", content: "Siehe 1. Mose 49:14 dazu." }]);
    const idx = new VaultVerseIndexer(v.app, () => mergeSettings(undefined));
    idx.events();
    await idx.buildAll();

    v.fire("delete", v.files[0]);
    expect(idx.countFor(BIBLE_BOOKS[0], 49, 14)).toBe(0);
    idx.dispose();
  });
});

/*
 * Two debounced passes that overlap.
 *
 * `buildAll` and `MediaIndexManager.reload` each carry a run number, because
 * two overlapping runs doubled every mention there. `processQueue` had none
 * and has the same problem: it removes a file from the index and enters it
 * again after an `await`. If a second pass starts in between, its `remove`
 * finds nothing left to clean up — both enter, and the badge beside the verse
 * number shows 2 instead of 1.
 *
 * Everyday triggers: a slow disk, a running sync, or the five-second ceiling
 * in `enqueue` that starts a second pass while the first is still reading.
 */
describe("VaultVerseIndexer — überlappende Durchgänge", () => {
  it("zählt eine Notiz nicht doppelt, wenn der zweite Lauf den ersten überholt", async () => {
    const file = Object.assign(new TFile(), {
      path: "Notes/a.md",
      basename: "a",
      extension: "md",
    });
    let readCounter = 0;
    const app = {
      vault: {
        getMarkdownFiles: () => [file],
        getAbstractFileByPath: (p: string) => (p === file.path ? file : null),
        // The first read takes longer than the gap between the two changes —
        // exactly the window in which the passes crossed.
        cachedRead: () =>
          new Promise<string>((res) =>
            setTimeout(() => res("Siehe 1. Mose 49:14 dazu."), readCounter++ === 0 ? 1000 : 5),
          ),
        on: () => ({}),
      },
      metadataCache: { getFileCache: () => null },
    } as any;

    const idx = new VaultVerseIndexer(app, () => mergeSettings(undefined));
    const enqueue = (p: string) => (idx as unknown as { enqueue(p: string): void }).enqueue(p);

    enqueue(file.path);
    await new Promise((r) => setTimeout(r, 620));
    enqueue(file.path);
    await new Promise((r) => setTimeout(r, 1600));
    await idx.settled();

    expect(idx.countFor(BIBLE_BOOKS[0], 49, 14)).toBe(1);
    idx.dispose();
  }, 20000);

  it("wirft nach dem Abmelden nichts mehr in den Index", async () => {
    // `dispose()` used to clear only the timer. A running pass read to the end
    // and then still entered its results — on a plugin reload it carried on
    // alongside the fresh instance's.
    const { app } = fakeApp([{ path: "Notes/a.md", content: "Siehe 1. Mose 49:14 dazu." }], 20);
    const idx = new VaultVerseIndexer(app, () => mergeSettings(undefined));

    const running = idx.buildAll();
    idx.dispose();
    await running;

    expect(idx.countFor(BIBLE_BOOKS[0], 49, 14)).toBe(0);
  });
});


/*
 * And the crossing of the two.
 *
 * `buildAll` was protected against itself by a run number, `processQueue`
 * against itself by the queue. Neither was protected against the other:
 * `buildAll` collects into its own maps and adopts them at the end, and
 * everything written into or removed from the *live* maps in the meantime was
 * gone afterwards.
 *
 * Everyday triggers: `onLayoutReady` plus a sync starting up, or a changed
 * setting while typing in the vault. Measured against the real vault the
 * window stands open for 211 ms — 3885 notes, 11.3 MB.
 */
describe("VaultVerseIndexer — Gesamtaufbau und entprellter Durchgang", () => {
  function manyNotes(count: number, content: string) {
    const contents = new Map<string, string>();
    for (let i = 0; i < count; i++) contents.set(`Notes/n${i}.md`, content);
    return contents;
  }

  function buildApp(contents: Map<string, string>, readDelay: number) {
    const files = [...contents.keys()].map((p) =>
      Object.assign(new TFile(), {
        path: p,
        basename: p.split("/").pop()!.replace(/\.md$/, ""),
        extension: "md",
      }),
    );
    const listeners: Record<string, ((...a: any[]) => void)[]> = {};
    return {
      files,
      fire: (name: string, ...args: unknown[]) => {
        for (const fn of listeners[name] ?? []) fn(...args);
      },
      app: {
        vault: {
          getMarkdownFiles: () => files.filter((f) => contents.has(f.path)),
          getAbstractFileByPath: (p: string) =>
            contents.has(p) ? (files.find((f) => f.path === p) ?? null) : null,
          cachedRead: (f: { path: string }) =>
            new Promise<string>((res) =>
              setTimeout(() => res(contents.get(f.path) ?? ""), readDelay),
            ),
          on: (name: string, fn: (...a: any[]) => void) => {
            (listeners[name] ??= []).push(fn);
            return {};
          },
        },
        metadataCache: { getFileCache: () => null },
      } as any,
    };
  }

  it("lässt eine während des Neuaufbaus gelöschte Notiz nicht zurückkommen", async () => {
    const contents = manyNotes(120, "Siehe 1. Mose 49:14 dazu.");
    const v = buildApp(contents, 2);
    const idx = new VaultVerseIndexer(v.app, () => mergeSettings(undefined));
    idx.events();

    await idx.buildAll();
    expect(idx.countFor(BIBLE_BOOKS[0], 49, 14)).toBe(120);

    const rebuildTimer = idx.buildAll();
    await new Promise((r) => setTimeout(r, 30));
    contents.delete("Notes/n0.md");
    v.fire("delete", v.files[0]);
    expect(idx.countFor(BIBLE_BOOKS[0], 49, 14), "direkt nach dem Löschen").toBe(119);

    await rebuildTimer;
    await idx.settled();

    expect(idx.countFor(BIBLE_BOOKS[0], 49, 14), "nach dem Neuaufbau").toBe(119);
    idx.dispose();
  }, 20000);

  it("verliert die Änderung einer während des Neuaufbaus geänderten Notiz nicht", async () => {
    // Enough files that the rebuild takes longer than the debounce.
    const contents = manyNotes(1500, "Nichts hier.");
    const v = buildApp(contents, 1);
    const idx = new VaultVerseIndexer(v.app, () => mergeSettings(undefined));
    idx.events();
    await idx.buildAll();
    expect(idx.countFor(BIBLE_BOOKS[0], 49, 14)).toBe(0);

    const rebuildTimer = idx.buildAll();
    await new Promise((r) => setTimeout(r, 30));
    contents.set("Notes/n0.md", "Siehe 1. Mose 49:14 dazu.");
    v.fire("modify", v.files[0]);

    await rebuildTimer;
    await new Promise((r) => setTimeout(r, 900));
    await idx.settled();

    expect(idx.countFor(BIBLE_BOOKS[0], 49, 14), "die Änderung steht im Index").toBe(1);
    idx.dispose();
  }, 30000);
});
