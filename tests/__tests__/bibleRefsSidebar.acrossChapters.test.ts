import { describe, it, expect } from "vitest";
import { TFile } from "obsidian";
import { BibleRefsSidebarView } from "../../src/views/BibleRefsSidebarView";
import { El, asFake } from "./support/fakedom";

/**
 * „Bibelstellen in Notiz“ with a passage across chapters: one row, and its
 * Bible text from both chapter files. The verse texts are invented.
 */

const CHAPTER_1 = "_System/Bibel/01 1. Mose/1. Mose 1.md";
const CHAPTER_2 = "_System/Bibel/01 1. Mose/1. Mose 2.md";

function createEnv(notes: Record<string, string>) {
  const contents = new Map<string, string>(Object.entries(notes));
  contents.set(CHAPTER_1, "# 1. Mose 1\n\n###### 30\nDreißig erfunden.\n\n###### 31\nEinunddreißig erfunden.\n");
  contents.set(CHAPTER_2, "# 1. Mose 2\n\n###### 1\nEins erfunden.\n\n###### 2\nZwei erfunden.\n\n###### 3\nDrei erfunden.\n");
  const files = new Map(
    [...contents.keys()].map((path) => [
      path,
      Object.assign(new TFile(), { path, basename: path.split("/").pop()!.replace(/\.md$/, ""), extension: "md" }),
    ]),
  );
  let active: TFile | null = null;
  const app: any = {
    vault: {
      configDir: ".obsidian",
      cachedRead: (file: TFile) => Promise.resolve(contents.get(file.path) ?? ""),
      getAbstractFileByPath: (p: string) => files.get(p) ?? null,
      on: () => ({}),
      off: () => {},
      adapter: { exists: async () => false, read: async () => "", getResourcePath: (p: string) => p },
    },
    metadataCache: {
      on: () => ({}),
      off: () => {},
      // The chapter's verse headings, as Obsidian caches them.
      getFileCache: (file: TFile) =>
        file.path === CHAPTER_1 ? { headings: [{ level: 6, heading: "30" }, { level: 6, heading: "31" }] } : null,
    },
    workspace: {
      getActiveFile: () => active,
      getActiveViewOfType: () => null,
      getLeavesOfType: () => [],
      onLayoutReady: (cb: () => void) => cb(),
      on: () => ({}),
      off: () => {},
    },
  };
  return { leaf: { app } as any, setActive: (path: string) => (active = files.get(path) ?? null) };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const walk = (el: El): El[] => [el, ...el.children.flatMap(walk)];
const words = (el: El): string => [el.text, ...el.children.map(words)].filter(Boolean).join("");

describe("BibleRefsSidebarView — a passage across chapters", () => {
  it("lists it once and shows the verses of both chapters", async () => {
    const env = createEnv({ "Notes/a.md": "Am Anfang: 1Mo 1:31-2:2 und [[1. Mose 1#31|1Mo 1:31-2:2]]." });
    const view = new BibleRefsSidebarView(env.leaf, { settings: () => ({ bibleFolder: "_System/Bibel" }) as any });
    await view.onOpen();
    env.setActive("Notes/a.md");
    await view.rescan();

    const rows = asFake(view.contentEl).querySelectorAll(".bsc-refs-item");
    expect(rows.map((r) => words(r))).toEqual(["1. Mose 1:31-2:2(×2)"]);

    void rows[0].click();
    await settle();

    // One passage block per chapter, drawn as the reader draws it.
    const bodies = walk(asFake(view.contentEl)).filter((e) => e.hasClass("bsc-refs-scripture-body"));
    expect(bodies.map((b) => words(b).replace(/\s+/g, " ").trim())).toEqual([
      "31Einunddreißig erfunden.",
      "2:1Eins erfunden.2Zwei erfunden.", // the space between verses comes from CSS
    ]);
    await view.onClose();
  });
});
