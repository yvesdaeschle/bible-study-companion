import { describe, it, expect, vi, afterEach } from "vitest";
import { TFile } from "obsidian";
import { BUILD_SLICE_MS, VaultVerseIndexer } from "../../src/indexers/VaultVerseIndexer";
import { mergeSettings } from "../../src/core/settings";

/**
 * A big vault must not freeze the interface during the first build.
 *
 * Measured on synthetic vaults: 20,000 ordinary notes of 4 KB build in about
 * 2 s with slices of at most 12 ms — fine. 2,000 notes of 400 KB (pasted books)
 * took 7 ms *per file*, and the build only handed the thread back every 50
 * files: one 425 ms freeze after the other. The build now yields on elapsed
 * time, and this test drives a fake clock so the result does not depend on the
 * speed of the machine.
 */

afterEach(() => vi.restoreAllMocks());

function build(count: number, msPerFile: number) {
  let clock = 0;
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  const files = Array.from({ length: count }, (_, i) =>
    Object.assign(new TFile(), { path: `Notes/n${i}.md`, basename: `n${i}`, extension: "md" }),
  );
  const app: any = {
    vault: {
      getMarkdownFiles: () => files,
      getAbstractFileByPath: () => null,
      cachedRead: async () => {
        clock += msPerFile;
        return "Siehe 1. Mose 49:14.";
      },
      on: () => ({}),
    },
    metadataCache: { getFileCache: () => null },
  };
  let yields = 0;
  const real = window.setTimeout.bind(window);
  vi.spyOn(window, "setTimeout").mockImplementation(((fn: () => void, ms?: number) => {
    if (ms === 0) yields++;
    return real(fn, ms);
  }) as typeof window.setTimeout);
  const indexer = new VaultVerseIndexer(app, () => mergeSettings(undefined));
  return { indexer, yields: () => yields };
}

describe("VaultVerseIndexer — yielding during a full build", () => {
  it("hands the thread back after a slice of heavy files, not after 50 of them", async () => {
    const { indexer, yields } = build(30, 5);
    await indexer.buildAll();
    // 5 ms per file: the 12 ms budget is used up after every third file.
    expect(yields()).toBe(10);
  });

  it("does not yield at all for a handful of cheap files", async () => {
    const { indexer, yields } = build(30, 0.1);
    await indexer.buildAll();
    expect(yields()).toBe(0);
  });

  it("keeps the slice short enough to stay under a frame", () => {
    expect(BUILD_SLICE_MS).toBeLessThanOrEqual(16);
  });
});

describe("VaultVerseIndexer — an empty vault", () => {
  it("finishes the first build with nothing in it and reports it as done", async () => {
    const { indexer, yields } = build(0, 5);
    await indexer.buildAll();

    expect(indexer.hasCompletedInitialBuild).toBe(true);
    expect(yields()).toBe(0);
  });
});

