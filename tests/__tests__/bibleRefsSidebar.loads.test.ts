import { describe, it, expect } from "vitest";
import { TFile } from "obsidian";
import { BibleRefsSidebarView } from "../../src/views/BibleRefsSidebarView";
import { El, asFake } from "./support/fakedom";
import { mergeSettings } from "../../src/core/settings";

/**
 * The sidebar's expansion loads (heading-lanes spec: "A slow expansion never
 * shows outdated material"). The chapter read of an expanded reference is held
 * on a promise the test releases, so "slow" is a state of the test, not a timing.
 */

const CHAPTER_PATH = "_System/Bibel/01 1. Mose/1. Mose 1.md";
const CHAPTER_TEXT = ["# 1. Mose 1", "", "***", "", "###### 1", "Erster erfundener Vers.", ""].join("\n");

function createEnv(notes: Record<string, string>) {
  const contents = new Map<string, string>(Object.entries(notes));
  contents.set(CHAPTER_PATH, CHAPTER_TEXT);
  const files = new Map(
    [...contents.keys()].map((path) => [
      path,
      Object.assign(new TFile(), {
        path,
        basename: path.split("/").pop()!.replace(/\.md$/, ""),
        extension: "md",
      }),
    ]),
  );

  const held: Array<() => void> = [];
  let hold = false;
  let active: TFile | null = null;

  const app: any = {
    vault: {
      configDir: ".obsidian",
      cachedRead: (file: TFile) => {
        const text = contents.get(file.path) ?? "";
        if (file.path !== CHAPTER_PATH || !hold) return Promise.resolve(text);
        return new Promise<string>((resolve) => held.push(() => resolve(text)));
      },
      getAbstractFileByPath: (p: string) => files.get(p) ?? null,
      on: () => ({}),
      off: () => {},
      adapter: { exists: async () => false, read: async () => "", getResourcePath: (p: string) => p },
    },
    metadataCache: { on: () => ({}), off: () => {} },
    workspace: {
      getActiveFile: () => active,
      getActiveViewOfType: () => null,
      getLeavesOfType: () => [],
      onLayoutReady: (cb: () => void) => cb(),
      on: () => ({}),
      off: () => {},
    },
  };

  return {
    leaf: { app } as any,
    setActive: (path: string) => {
      active = files.get(path) ?? null;
    },
    setContent: (path: string, text: string) => contents.set(path, text),
    holdChapterReads: () => {
      hold = true;
    },
    heldCount: () => held.length,
    releaseChapterReads: () => {
      hold = false;
      while (held.length) held.shift()!();
    },
  };
}

const settings = () => ({ bibleFolder: "_System/Bibel" }) as any;
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const hosts = (view: BibleRefsSidebarView) => (view as any)._children.length as number;
const items = (view: BibleRefsSidebarView) => asFake(view.contentEl).querySelectorAll(".bsc-refs-item");
const passageCards = (view: BibleRefsSidebarView) => {
  const walk = (el: El): El[] => [el, ...el.children.flatMap(walk)];
  return walk(asFake(view.contentEl)).filter((e) => e.hasClass("bsc-refs-scripture"));
};

async function opened(notes: Record<string, string>, first: string) {
  const env = createEnv(notes);
  const view = new BibleRefsSidebarView(env.leaf, { settings });
  await view.onOpen();
  env.setActive(first);
  await view.rescan();
  return { env, view };
}

describe("BibleRefsSidebarView — expansion loads", () => {
  it("draws nothing when a load finishes after the note was switched", async () => {
    const { env, view } = await opened(
      { "Notes/a.md": "1. Mose 1:1", "Notes/b.md": "Jesaja 40:8" },
      "Notes/a.md",
    );
    env.holdChapterReads();
    void items(view)[0].click();
    await settle();
    expect(env.heldCount()).toBe(1);

    env.setActive("Notes/b.md");
    await view.rescan();
    const before = hosts(view);
    env.releaseChapterReads();
    await settle();

    expect(view.getCurrentFile()?.path).toBe("Notes/b.md");
    expect(passageCards(view)).toHaveLength(0);
    expect(hosts(view)).toBe(before);
    await view.onClose();
  });

  it("draws the load when nothing superseded it", async () => {
    const { env, view } = await opened({ "Notes/a.md": "1. Mose 1:1" }, "Notes/a.md");
    env.holdChapterReads();
    void items(view)[0].click();
    await settle();
    env.releaseChapterReads();
    await settle();

    expect(passageCards(view)).toHaveLength(1);
    expect(hosts(view)).toBe(0);
    await view.onClose();
  });

  it("takes the study pane away when its passage leaves the note", async () => {
    const env = createEnv({ "Notes/a.md": "1. Mose 1:1" });
    const view = new BibleRefsSidebarView(env.leaf, {
      settings: () => ({ ...mergeSettings(undefined), bibleFolder: "_System/Bibel" }),
      indexer: { hasCompletedInitialBuild: true, notesFor: () => [], chapterMentionsFor: () => [], mentionsFor: () => [], onUpdate: () => () => {} } as any,
      media: { forVerse: () => [], resolve: () => null } as any,
    });
    await view.onOpen();
    env.setActive("Notes/a.md");
    await view.rescan();
    await items(view)[0].click();
    await settle();
    expect(hosts(view)).toBe(1);

    env.setContent("Notes/a.md", "Nichts mehr zu lesen.");
    await view.rescan(true, undefined, true);

    expect(view.getCurrentReferences()).toHaveLength(0);
    expect(hosts(view)).toBe(0);
    await view.onClose();
  });

  it("draws once when two loads for one row overlap", async () => {
    const { env, view } = await opened({ "Notes/a.md": "1. Mose 1:1" }, "Notes/a.md");
    env.holdChapterReads();
    void items(view)[0].click();
    await settle();
    void view.refreshExpanded();
    await settle();
    // The second load waits for the first to stop drawing into the row.
    expect(env.heldCount()).toBe(1);

    env.releaseChapterReads();
    await settle();

    expect(passageCards(view)).toHaveLength(1);
    expect(hosts(view)).toBe(0);
    await view.onClose();
  });

  it("drops a load whose row was closed before it finished", async () => {
    const { env, view } = await opened({ "Notes/a.md": "1. Mose 1:1" }, "Notes/a.md");
    env.holdChapterReads();
    void items(view)[0].click();
    await settle();
    await items(view)[0].click();
    env.releaseChapterReads();
    await settle();

    expect(passageCards(view)).toHaveLength(0);
    expect(hosts(view)).toBe(0);
    await view.onClose();
  });
});
