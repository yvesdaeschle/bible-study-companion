import { describe, it, expect, vi } from "vitest";
import { StudyPane } from "../../src/views/StudyPane";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { mergeSettings } from "../../src/core/settings";
import { El } from "./support/fakedom";

const app: any = {
  vault: {
    cachedRead: () =>
      new Promise<string>((res) => setTimeout(() => res("Gedanke mit 1. Mose 49:14."), 5)),
    getResourcePath: () => "",
  },
  metadataCache: { getFirstLinkpathDest: () => null },
};

const mention = (path: string) => ({
  file: { path, basename: path.split("/").pop()!.replace(/\.md$/, "") },
  sourcePath: path,
  mention: { matchText: "1Mo 49:14", line: 1, form: "plain" },
  snippet: { text: "1Mo 49:14", matchStart: 0, matchEnd: 9, truncatedBefore: false, truncatedAfter: false },
});

const indexer: any = {
  mentionsFor: () => [mention("Notes/a.md")],
};
const media: any = { forVerse: () => [], resolve: () => null };

describe("StudyPane — concurrency", () => {
  it("does not stack duplicate sections when draws overlap", async () => {
    const container = new El();
    const pane = new StudyPane(
      app,
      container as any,
      () => mergeSettings(undefined),
      indexer,
      () => "Verstext",
      media,
      async () => {},
    );

    await pane.setVerse(BIBLE_BOOKS[0], 49, 14);
    const single = container.spans();

    const a = pane.setVerse(BIBLE_BOOKS[0], 49, 15);
    const b = pane.refresh();
    await Promise.all([a, b]);
    const overlapping = container.spans();

    expect(overlapping).toEqual(single);
  });

  it("renders all mentions even when the off-screen build container reports isConnected === false", async () => {
    // Regression: in a real browser, document.createElement('div') starts detached
    // (isConnected === false) until StudyPane swaps it into streamEl. MentionList
    // previously aborted on the first card whenever area.isConnected was false.
    const container = new El();
    const detachedDoc = {
      createElement: (tag: string) => {
        const el = new El(tag);
        Object.defineProperty(el, "isConnected", { get: () => false, configurable: true });
        const origCreateDiv = el.createDiv.bind(el);
        el.createDiv = (...args: Parameters<El["createDiv"]>) => {
          const child = origCreateDiv(...args);
          Object.defineProperty(child, "isConnected", { get: () => false, configurable: true });
          return child;
        };
        return el;
      },
    };
    Object.defineProperty(container, "ownerDocument", { value: detachedDoc, configurable: true });

    const multiIndexer: any = {
      mentionsFor: () => [mention("Notes/a.md"), mention("Notes/b.md"), mention("Notes/c.md")],
    };
    const pane = new StudyPane(
      app,
      container as any,
      () => mergeSettings(undefined),
      multiIndexer,
      () => "Verstext",
      media,
      async () => {},
    );

    await pane.setVerse(BIBLE_BOOKS[0], 49, 14);
    expect(container.querySelectorAll(".bsc-mention-card")).toHaveLength(3);
  });
});

describe("StudyPane — mentions", () => {
  function rendered(container: El): string | null {
    let match: string | null = null;
    const walk = (e: El) => {
      if (e.cls.includes("bsc-card-body") && e.cls.includes("markdown-rendered")) {
        match = e.children.map((k) => k.text).join("");
      }
      e.children.forEach(walk);
    };
    walk(container);
    return match;
  }

  async function draw(m: unknown, snippet: unknown): Promise<El> {
    const container = new El();
    const pane = new StudyPane(
      app,
      container as any,
      () => mergeSettings(undefined),
      {
        mentionsFor: () => [
          { file: { path: "Notes/test.md", basename: "test" }, sourcePath: "Notes/test.md", mention: m, snippet },
        ],
      } as any,
      () => "Verstext",
      media,
      async () => {},
    );
    await pane.setVerse(BIBLE_BOOKS[0], 1, 1);
    return container;
  }

  it("names an embed in one line instead of rendering the card inside the card", async () => {
    const container = await draw(
      { matchText: "![[1. Mose 1#1-3]]", line: 4, form: "wikilink" },
      { text: "![[1. Mose 1#1-3]]", matchStart: 0, matchEnd: 18, truncatedBefore: false, truncatedAfter: false },
    );
    expect(rendered(container)).toBe("");
    expect(textOfAll(container)).toContain("als Karte ein");
  });

  it("wraps a running-text hit before rendering", async () => {
    const container = await draw(
      { matchText: "1. Mose 1:1", line: 9, form: "plain" },
      { text: "Vorher 1. Mose 1:1 nachher", matchStart: 7, matchEnd: 18, truncatedBefore: false, truncatedAfter: false },
    );
    expect(rendered(container)).toBe(
      'Vorher <span class="bsc-mention">1. Mose 1:1</span> nachher',
    );
  });

  it("does not wrap a wiki link — Obsidian would stop resolving it", async () => {
    const container = await draw(
      { matchText: "[[1. Mose 1#1]]", line: 1, form: "wikilink" },
      { text: "Siehe [[1. Mose 1#1]] dazu", matchStart: 6, matchEnd: 21, truncatedBefore: false, truncatedAfter: false },
    );
    expect(rendered(container)).not.toContain("<span");
    expect(rendered(container)).toBe("Siehe [[1. Mose 1#1]] dazu");
  });
});

describe("StudyPane — hint about a swamping folder", () => {
  async function areaWith(paths: string[]) {
    const excluded: string[] = [];
    const container = new El();
    const pane = new StudyPane(
      app,
      container as any,
      () => mergeSettings(undefined),
      { mentionsFor: () => paths.map(mention) } as any,
      () => "Verstext",
      media,
      async (folder: string) => { excluded.push(folder); },
    );
    await pane.setVerse(BIBLE_BOOKS[0], 49, 14);
    return { container, excluded };
  }

  function box(el: El): El | null {
    if (el.cls.includes("bsc-study-uebermacht")) return el;
    for (const kind of el.children) {
      const match = box(kind);
      if (match) return match;
    }
    return null;
  }

  const fromArchive = (n: number) => Array.from({ length: n }, (_, i) => `_Archive/n${i}.md`);
  const fromNotes = (n: number) => Array.from({ length: n }, (_, i) => `Notes/n${i}.md`);

  it("names the folder and how much it supplies", async () => {
    const v = await areaWith([...fromArchive(18), ...fromNotes(2)]);
    const k = box(v.container);
    expect(k).not.toBeNull();
    const text = k!.children.map((c) => c.text).join(" ");
    expect(text).toContain("18 von 20");
    expect(text).toContain("_Archive");
  });

  it("excludes the folder when the button is pressed", async () => {
    const v = await areaWith([...fromArchive(18), ...fromNotes(2)]);
    const button = box(v.container)!.querySelector("button.bsc-chip")!;
    (button.onclick as () => void)();
    expect(v.excluded).toEqual(["_Archive"]);
  });

  it("stays quiet when the mentions are spread out", async () => {
    const v = await areaWith([...fromArchive(10), ...fromNotes(10)]);
    expect(box(v.container)).toBeNull();
  });

  it("stays quiet when there are few mentions", async () => {
    const v = await areaWith(fromArchive(4));
    expect(box(v.container)).toBeNull();
  });
});

describe("StudyPane — redraws and failures", () => {
  const MOSE = BIBLE_BOOKS[0];

  function build(options: { hold?: boolean } = {}) {
    const state = { hold: options.hold ?? false, release: null as null | (() => void), calls: 0 };
    const gatedApp: any = {
      vault: {
        cachedRead: () => {
          if (!state.hold) return Promise.resolve("ok");
          return new Promise<string>((resolve) => {
            const before = state.release;
            state.release = () => {
              state.hold = false;
              before?.();
              resolve("ok");
            };
          });
        },
        getResourcePath: () => "",
      },
      metadataCache: { getFirstLinkpathDest: () => null },
    };
    const fakeMedia: any = {
      forVerse: () => {
        state.calls++;
        return [];
      },
      resolve: () => null,
    };
    const container = new El();
    const pane = new StudyPane(
      gatedApp,
      container as any,
      () => mergeSettings(undefined),
      indexer,
      () => "Verstext",
      fakeMedia,
      async () => {},
    );
    return { pane, container, state, fakeMedia };
  }

  function titleOf(e: El): string {
    if (e.cls.split(/\s+/).includes("bsc-study-ref")) return e.text;
    for (const kind of e.children) {
      const t = titleOf(kind);
      if (t) return t;
    }
    return "";
  }

  it("redraws for the same verse", async () => {
    const { pane, state } = build();
    await pane.setVerse(MOSE, 49, 14);
    const before = state.calls;
    await pane.setVerse(MOSE, 49, 14);
    expect(state.calls).toBeGreaterThan(before);
  });

  it("keeps the previous content when building fails and marks stale status", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { pane, container, fakeMedia } = build();
    await pane.setVerse(MOSE, 49, 14);
    const before = container.spans();
    const titleBefore = titleOf(container);

    fakeMedia.forVerse = () => {
      throw new Error("boom");
    };
    await pane.setVerse(MOSE, 49, 15);

    expect(container.spans()).toEqual(before);
    expect(titleOf(container)).toBe(titleBefore);
    expect(warn).toHaveBeenCalled();
    const stale = () => container.querySelectorAll(".bsc-study-stale");
    expect(stale()).toHaveLength(1);
    expect(stale()[0].getAttribute("role")).toBe("status");
    fakeMedia.forVerse = () => [];
    await pane.setVerse(MOSE, 49, 15);
    expect(stale()).toHaveLength(0);
    warn.mockRestore();
  });

  it("reports a repeatedly failing rebuild only once within a minute", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const failing: any = { mentionsFor: () => [] };
    const brokenMedia: any = { forVerse: () => { throw new Error("Datenträger weg"); }, resolve: () => null };
    const pane = new StudyPane(app, new El() as any, () => mergeSettings(undefined), failing, () => "Verstext", brokenMedia, async () => {});
    (globalThis as any).__notices = [];
    await pane.setVerse(BIBLE_BOOKS[0], 49, 14);
    await pane.refresh();
    await pane.refresh();
    const said = ((globalThis as any).__notices as string[]).filter((n) => String(n).includes("konnte nicht aktualisiert werden"));
    expect(said.length).toBe(1);
    warn.mockRestore();
  });
});

function textOfAll(el: any): string {
  return [el.text ?? "", ...(el.children ?? []).map(textOfAll)].join(" ");
}
