import { describe, it, expect, vi, afterEach } from "vitest";
import { TFile } from "obsidian";
import { VaultVerseIndexer } from "../../src/indexers/VaultVerseIndexer";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { mergeSettings } from "../../src/core/settings";
import { drive, useVirtualTime } from "./support/fakeTime";

useVirtualTime();

/**
 * A file that cannot be read must not take the index with it.
 *
 * `getMarkdownFiles()` lists a file, and by the time `cachedRead` gets to it a
 * sync has deleted it, or it is a placeholder that was never downloaded. The
 * read rejects. Nothing caught that: the whole pass was abandoned and its
 * rejection swallowed, the first build never reported completion (the sidebar
 * said „Indexierung läuft noch…“ for good), and the run-state flags stayed set.
 */

const MOSE = BIBLE_BOOKS[0];
const HIT = "Siehe 1. Mose 49:14 dazu.";

function world(notes: Record<string, string>, unreadable: string[] = []) {
  const files = Object.keys(notes).map((path) =>
    Object.assign(new TFile(), {
      path,
      basename: path.split("/").pop()!.replace(/\.md$/, ""),
      extension: "md",
    }),
  );
  const broken = new Set(unreadable);
  const contents = new Map(Object.entries(notes));

  const app = {
    vault: {
      getMarkdownFiles: () => files,
      getAbstractFileByPath: (p: string) => files.find((f) => f.path === p) ?? null,
      cachedRead: async (f: { path: string }) => {
        if (broken.has(f.path)) throw new Error(`ENOENT: ${f.path}`);
        return contents.get(f.path) ?? "";
      },
      on: () => ({}),
    },
    metadataCache: { getFileCache: () => null },
  } as any;

  return {
    app,
    contents,
    fix: (path: string) => broken.delete(path),
    enqueue: (idx: VaultVerseIndexer, path: string) =>
      (idx as unknown as { enqueue(p: string): void }).enqueue(path),
    index: () => new VaultVerseIndexer(app, () => mergeSettings(undefined)),
  };
}

afterEach(() => vi.restoreAllMocks());

describe("VaultVerseIndexer — one unreadable file during the first build", () => {
  it("indexes everything else and reports completion", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const w = world(
      { "Notes/a.md": HIT, "Notes/broken.md": HIT, "Notes/c.md": HIT },
      ["Notes/broken.md"],
    );
    const idx = w.index();
    let notified = 0;
    idx.onUpdate(() => notified++);

    await drive(idx.buildAll());

    expect(idx.countFor(MOSE, 49, 14), "the two readable notes").toBe(2);
    expect(idx.hasCompletedInitialBuild).toBe(true);
    expect(notified, "listeners were told").toBe(1);
    expect(warn, "the skipped path is logged once").toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0].join(" "))).toContain("Notes/broken.md");
    idx.dispose();
  });

  it("keeps following changes afterwards", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const w = world({ "Notes/a.md": HIT, "Notes/broken.md": HIT }, ["Notes/broken.md"]);
    const idx = w.index();
    await drive(idx.buildAll());
    expect(idx.countFor(MOSE, 49, 14), "the readable note is in").toBe(1);

    w.contents.set("Notes/a.md", "Nichts mehr.");
    w.enqueue(idx, "Notes/a.md");
    await vi.advanceTimersByTimeAsync(700);
    await drive(idx.settled());
    expect(idx.countFor(MOSE, 49, 14), "an edit is picked up").toBe(0);

    // And a later full build picks the file up once it can be read again.
    w.fix("Notes/broken.md");
    await drive(idx.buildAll());
    expect(idx.countFor(MOSE, 49, 14)).toBe(1);
    idx.dispose();
  });

  it("does not let a change that arrives during the build pile up forever", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const w = world({ "Notes/a.md": HIT, "Notes/broken.md": HIT }, ["Notes/broken.md"]);
    const idx = w.index();
    await drive(idx.buildAll());

    // After a finished pass the index no longer counts as „building“.
    expect((idx as any).buildRunning).toBe(false);
    idx.dispose();
  });
});

describe("VaultVerseIndexer — one failing file in a batch", () => {
  it("processes the rest of the batch and tells the listeners", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const w = world({ "Notes/a.md": "Leer.", "Notes/b.md": "Leer.", "Notes/c.md": "Leer." });
    const idx = w.index();
    await drive(idx.buildAll());
    let notified = 0;
    idx.onUpdate(() => notified++);

    w.contents.set("Notes/a.md", HIT);
    w.contents.set("Notes/b.md", HIT);
    w.contents.set("Notes/c.md", HIT);
    // The second one cannot be read any more.
    const broken = new Set(["Notes/b.md"]);
    const read = w.app.vault.cachedRead;
    w.app.vault.cachedRead = async (f: { path: string }) => {
      if (broken.has(f.path)) throw new Error("ENOENT");
      return read(f);
    };
    for (const p of ["Notes/a.md", "Notes/b.md", "Notes/c.md"]) w.enqueue(idx, p);
    await vi.advanceTimersByTimeAsync(700);
    await drive(idx.settled());

    expect(idx.countFor(MOSE, 49, 14), "a and c, not b").toBe(2);
    expect(notified, "listeners were told once").toBe(1);
    idx.dispose();
  });
});

describe("VaultVerseIndexer — a listener that throws", () => {
  it("does not keep the other views from hearing of the update, and says so in the console", async () => {
    const w = world({ "Notes/a.md": HIT });
    const idx = w.index();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    let heard = 0;
    idx.onUpdate(() => { throw new Error("view broke"); });
    idx.onUpdate(() => { heard++; });
    await drive(idx.buildAll());
    expect(heard).toBe(1);
    expect(error).toHaveBeenCalled();
  });
});
