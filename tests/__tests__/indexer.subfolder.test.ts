import { describe, it, expect } from "vitest";
import { TFile } from "obsidian";
import { VaultVerseIndexer } from "../../src/indexers/VaultVerseIndexer";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { mergeSettings } from "../../src/core/settings";

function fakeApp(specs: { path: string; content: string; frontmatter?: Record<string, any> }[]) {
  const files = specs.map((d) =>
    Object.assign(new TFile(), {
      path: d.path,
      basename: d.path.split("/").pop()!.replace(/\.md$/, ""),
      extension: "md",
    }),
  );
  const contents = new Map(specs.map((d) => [d.path, d.content]));
  const frontmatters = new Map(specs.map((d) => [d.path, d.frontmatter ?? null]));

  return {
    app: {
      vault: {
        getMarkdownFiles: () => files,
        getAbstractFileByPath: (p: string) => files.find((f) => f.path === p) ?? null,
        cachedRead: async (f: { path: string }) => contents.get(f.path) ?? "",
        on: () => ({}),
      },
      metadataCache: {
        getFileCache: (f: { path: string }) => {
          const fm = frontmatters.get(f.path);
          return fm ? { frontmatter: fm } : null;
        },
      },
    } as any,
    contents,
  };
}

describe("VaultVerseIndexer — mentions", () => {
  it("indexes every verse displayed by a Markdown link alias", async () => {
    const { app } = fakeApp([
      {
        path: "Notes/Verweise.md",
        content: "[1. Mose 32:24-30](1. Mose 32#24)",
      },
    ]);

    const idx = new VaultVerseIndexer(app, () => mergeSettings({}));
    await idx.buildAll();

    for (let verse = 24; verse <= 30; verse++) {
      const mentions = idx.mentionsFor(BIBLE_BOOKS[0], 32, verse);
      expect(mentions).toHaveLength(1);
      expect(mentions[0].file.path).toBe("Notes/Verweise.md");
      expect(mentions[0].mention.endVerse).toBe(30);
    }
    expect(idx.mentionsFor(BIBLE_BOOKS[0], 32, 31)).toHaveLength(0);
  });
});

describe("VaultVerseIndexer — references in chosen properties (M1)", () => {
  const NOTE = { path: "Notes/2026-10-16.md", content: "---\ntagestext: Joh 3:16\n---\nErfundener Tagesgedanke.\n" };

  it("counts nothing from the frontmatter by default", async () => {
    const { app } = fakeApp([NOTE]);
    const idx = new VaultVerseIndexer(app, () => mergeSettings({}));
    await idx.buildAll();
    expect(idx.mentionsFor(BIBLE_BOOKS[42], 3, 16)).toHaveLength(0);
  });

  it("counts a named property and shows its line as the snippet", async () => {
    const { app } = fakeApp([NOTE]);
    const idx = new VaultVerseIndexer(app, () => mergeSettings({ referenceProperties: ["tagestext"] }));
    await idx.buildAll();
    const [hit] = idx.mentionsFor(BIBLE_BOOKS[42], 3, 16);
    expect(hit.mention.property).toBe("tagestext");
    expect(hit.snippet.text).toBe("tagestext: Joh 3:16");
    expect(hit.snippet.text.slice(hit.snippet.matchStart, hit.snippet.matchEnd)).toBe("Joh 3:16");
  });
});
