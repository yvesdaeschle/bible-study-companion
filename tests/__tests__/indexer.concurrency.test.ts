import { describe, it, expect, vi } from "vitest";
import { TFile } from "obsidian";
import { VaultVerseIndexer } from "../../src/indexers/VaultVerseIndexer";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { mergeSettings } from "../../src/core/settings";
import { drive, useVirtualTime } from "./support/fakeTime";

useVirtualTime();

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


describe("VaultVerseIndexer — concurrency", () => {
  it("two concurrent buildAll() calls double every mention", async () => {
    const { app } = fakeApp([
      { path: "Notes/a.md", content: "Siehe 1. Mose 49:14 dazu." },
      { path: "Notes/b.md", content: "Auch [[1. Mose 49#14]] gehört dazu." },
    ]);
    const idx = new VaultVerseIndexer(app, () => mergeSettings(undefined));

    // A single pass: the expected value.
    await drive(idx.buildAll());
    const einfach = idx.countFor(BIBLE_BOOKS[0], 49, 14);

    // Two overlapping passes — onLayoutReady and the debounced rebuild after
    // a settings change, say.
    await drive(Promise.all([idx.buildAll(), idx.buildAll()]));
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
describe("VaultVerseIndexer — renaming", () => {
  it("does not count a renamed note twice", async () => {
    const v = fakeApp([{ path: "Notes/a.md", content: "Siehe 1. Mose 49:14 dazu." }]);
    const idx = new VaultVerseIndexer(v.app, () => mergeSettings(undefined));
    idx.events();
    await drive(idx.buildAll());
    expect(idx.countFor(BIBLE_BOOKS[0], 49, 14)).toBe(1);

    v.contents.set("Notes/b.md", v.contents.get("Notes/a.md")!);
    v.files[0].path = "Notes/b.md";
    v.files[0].basename = "b";
    v.fire("rename", v.files[0], "Notes/a.md");
    await vi.advanceTimersByTimeAsync(700);

    expect(idx.countFor(BIBLE_BOOKS[0], 49, 14), "after the rename").toBe(1);
    expect(idx.mentionsFor(BIBLE_BOOKS[0], 49, 14)[0]?.file.path).toBe("Notes/b.md");
    idx.dispose();
  });

  it("clears a deleted note out of the index completely", async () => {
    const v = fakeApp([{ path: "Notes/a.md", content: "Siehe 1. Mose 49:14 dazu." }]);
    const idx = new VaultVerseIndexer(v.app, () => mergeSettings(undefined));
    idx.events();
    await drive(idx.buildAll());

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
describe("VaultVerseIndexer — overlapping passes", () => {
  it("does not count a note twice when the second run overtakes the first", async () => {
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
    await vi.advanceTimersByTimeAsync(620);
    enqueue(file.path);
    await vi.advanceTimersByTimeAsync(1600);
    await drive(idx.settled());

    expect(idx.countFor(BIBLE_BOOKS[0], 49, 14)).toBe(1);
    idx.dispose();
  }, 20000);

  it("puts nothing into the index after disposal", async () => {
    // `dispose()` used to clear only the timer. A running pass read to the end
    // and then still entered its results — on a plugin reload it carried on
    // alongside the fresh instance's.
    const { app } = fakeApp([{ path: "Notes/a.md", content: "Siehe 1. Mose 49:14 dazu." }], 20);
    const idx = new VaultVerseIndexer(app, () => mergeSettings(undefined));

    const running = idx.buildAll();
    idx.dispose();
    await drive(running);

    expect(idx.countFor(BIBLE_BOOKS[0], 49, 14)).toBe(0);
  });

  it("leaves no ghost entries when a note is deleted while processQueue is reading it", async () => {
    let releaseRead: (text: string) => void = () => {};
    const file = Object.assign(new TFile(), { path: "Notes/a.md", basename: "a", extension: "md" });
    let alive = true;
    const listeners: Record<string, ((...a: any[]) => void)[]> = {};
    const app = {
      vault: {
        getMarkdownFiles: () => (alive ? [file] : []),
        getAbstractFileByPath: (p: string) => (alive && p === file.path ? file : null),
        cachedRead: () => new Promise<string>((res) => { releaseRead = res; }),
        on: (name: string, fn: (...a: any[]) => void) => {
          (listeners[name] ??= []).push(fn);
          return {};
        },
      },
      metadataCache: { getFileCache: () => null },
    } as any;

    const idx = new VaultVerseIndexer(app, () => mergeSettings(undefined));
    idx.events();
    for (const fn of listeners.modify ?? []) fn(file);
    await vi.advanceTimersByTimeAsync(650);

    // Delete occurs while cachedRead is still in flight.
    alive = false;
    for (const fn of listeners.delete ?? []) fn(file);
    releaseRead("Siehe 1. Mose 49:14 dazu.");
    await drive(idx.settled());

    expect(idx.countFor(BIBLE_BOOKS[0], 49, 14)).toBe(0);
    idx.dispose();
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
describe("VaultVerseIndexer — full build and debounced pass", () => {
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

  it("does not let a note deleted during the rebuild come back", async () => {
    const contents = manyNotes(120, "Siehe 1. Mose 49:14 dazu.");
    const v = buildApp(contents, 2);
    const idx = new VaultVerseIndexer(v.app, () => mergeSettings(undefined));
    idx.events();

    await drive(idx.buildAll());
    expect(idx.countFor(BIBLE_BOOKS[0], 49, 14)).toBe(120);

    const rebuildTimer = idx.buildAll();
    await vi.advanceTimersByTimeAsync(30);
    contents.delete("Notes/n0.md");
    v.fire("delete", v.files[0]);
    expect(idx.countFor(BIBLE_BOOKS[0], 49, 14), "immediately after the delete").toBe(119);

    await drive(rebuildTimer);
    await drive(idx.settled());

    expect(idx.countFor(BIBLE_BOOKS[0], 49, 14), "after the rebuild").toBe(119);
    idx.dispose();
  }, 20000);

  it("does not lose the change to a note edited during the rebuild", async () => {
    // Enough files that the rebuild takes longer than the debounce.
    const contents = manyNotes(1500, "Nichts hier.");
    const v = buildApp(contents, 1);
    const idx = new VaultVerseIndexer(v.app, () => mergeSettings(undefined));
    idx.events();
    await drive(idx.buildAll());
    expect(idx.countFor(BIBLE_BOOKS[0], 49, 14)).toBe(0);

    const rebuildTimer = idx.buildAll();
    await vi.advanceTimersByTimeAsync(30);
    contents.set("Notes/n0.md", "Siehe 1. Mose 49:14 dazu.");
    v.fire("modify", v.files[0]);

    await drive(rebuildTimer);
    await vi.advanceTimersByTimeAsync(900);
    await drive(idx.settled());

    expect(idx.countFor(BIBLE_BOOKS[0], 49, 14), "the change is in the index").toBe(1);
    idx.dispose();
  }, 30000);

  it("signals hasCompletedInitialBuild only after the first buildAll resolves and retains it across incremental rebuilds", async () => {
    const v = fakeApp([{ path: "Notes/a.md", content: "Siehe 1. Mose 49:14 dazu." }], 10);
    const idx = new VaultVerseIndexer(v.app, () => mergeSettings(undefined));

    // Initially false
    expect(idx.hasCompletedInitialBuild).toBe(false);

    // During initial buildAll, still false
    const buildPromise = idx.buildAll();
    expect(idx.hasCompletedInitialBuild).toBe(false);

    // After initial buildAll resolves, flips to true
    await drive(buildPromise);
    expect(idx.hasCompletedInitialBuild).toBe(true);

    // Incremental rebuild does NOT flip it back to false
    const rebuildPromise = idx.buildAll();
    expect(idx.hasCompletedInitialBuild).toBe(true);
    await drive(rebuildPromise);
    expect(idx.hasCompletedInitialBuild).toBe(true);

    idx.dispose();
  });
});
