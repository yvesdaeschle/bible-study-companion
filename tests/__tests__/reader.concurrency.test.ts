import { describe, it, expect, afterEach } from "vitest";
import { BibleReaderView } from "../../src/views/BibleReaderView";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { mergeSettings } from "../../src/core/settings";
import { El } from "./support/fakedom";
import { TFile } from "obsidian";

/**
 * Concurrency in the adapters.
 *
 * These cases could not be checked against the Obsidian-free core alone — they
 * arise only from *when* the adapters do something. Every one of them has done
 * real damage at some point.
 */

const MOSE = BIBLE_BOOKS[0];           // 1. Mose
const MATTHEW = BIBLE_BOOKS[39];     // Matthäus

function chapter(text: string) { return `# X\n\n***\n\n###### 1\n${text}\n`; }

/** The 1. Mose file reads slowly, the Matthäus file quickly. */
const files: Record<string, { content: string; ms: number }> = {
  "_System/Bibel/01 1. Mose/1. Mose 1.md": { content: chapter("ALTER VERS AUS 1. MOSE"), ms: 40 },
  "_System/Bibel/40 Matthäus/Matthäus 1.md": { content: chapter("NEUER VERS AUS MATTHAEUS"), ms: 1 },
};

/** Collects the vault listeners so a test can fire them. */
const listeners: Record<string, ((...a: any[]) => void)[]> = {};
function on(name: string, fn: (...a: any[]) => void) {
  (listeners[name] ??= []).push(fn);
  return {};
}
function fire(name: string, ...args: unknown[]) {
  for (const fn of listeners[name] ?? []) fn(...args);
}

const app: any = {
  vault: {
    on,
    getAbstractFileByPath: (p: string) => {
      const d = files[p.normalize("NFC")];
      if (!d) return null;
      const f = new TFile();
      f.path = p;
      return f;
    },
    cachedRead: (f: any) =>
      new Promise<string>((res) => setTimeout(() => res(files[f.path.normalize("NFC")].content), files[f.path.normalize("NFC")].ms)),
  },
  metadataCache: { getFirstLinkpathDest: () => null },
  workspace: { requestSaveLayout: () => {} },
};

const indexer: any = { countFor: () => 0, notesFor: () => [], chapterMentionsFor: () => [], mentionsFor: () => [], onUpdate: () => () => {} };
const media: any = { forVerse: () => [], resolve: () => null };

function textInTree(e: El): string {
  return [e.text, ...e.children.map(textInTree)].filter(Boolean).join(" | ");
}

describe("BibleReaderView — concurrency", () => {
  it("a chapter coming back late overwrites the newer one", async () => {
    const leaf: any = { app };
    const view = new BibleReaderView(
      leaf,
      {
        settings: () => mergeSettings(undefined),
        indexer,
        media,
        excludeFolder: async () => {},
      },
    );
    (view as any).app = app;
    await view.onOpen();

    // Two jumps in quick succession — like two clicks on ›, or omnibox input
    // while the previous chapter is still loading.
    const langsam = view.gotoPosition(MOSE, 1, null);        // liest 40 ms
    const schnell = view.gotoPosition(MATTHEW, 1, null);   // liest 1 ms
    await Promise.all([langsam, schnell]);

    const title = (view as any).titleTextEl.text;
    const displayed = textInTree((view as any).bodyEl);
    console.log("Titel:", title);
    console.log("Angezeigt:", displayed);
    console.log("view.book:", (view as any).book.name, "chapter:", (view as any).chapter);

    expect(displayed).toContain("MATTHAEUS");
    expect(displayed).not.toContain("1. MOSE");
  });
});

/**
 * A second Bible view — or an editor window open beside it — never caught the
 * chapter text up: the view listened only to the indexer, and that explicitly
 * skips the Bible folder. Stale wording stayed on screen indefinitely.
 */
describe("BibleReaderView — change to the displayed file", () => {
  const MT_PATH = "_System/Bibel/40 Matthäus/Matthäus 1.md";
  const MT_URSPRUNG = files[MT_PATH].content;
  afterEach(() => {
    files[MT_PATH].content = MT_URSPRUNG;
  });

  async function openedView() {
    const view = new BibleReaderView(
      { app } as any,
      {
        settings: () => mergeSettings(undefined),
        indexer,
        media,
        excludeFolder: async () => {},
      },
    );
    (view as any).app = app;
    await view.onOpen();
    await view.gotoPosition(MATTHEW, 1, null);
    return view;
  }

  function file(path: string): TFile {
    const f = new TFile();
    f.path = path;
    return f;
  }

  it("redraws when the displayed chapter file changes", async () => {
    const view = await openedView();
    expect(textInTree((view as any).bodyEl)).toContain("NEUER VERS AUS MATTHAEUS");

    files[MT_PATH].content = chapter("VON AUSSEN GEAENDERT");
    fire("modify", file(MT_PATH));
    await new Promise((r) => setTimeout(r, 20));

    expect(textInTree((view as any).bodyEl)).toContain("VON AUSSEN GEAENDERT");
  });

  it("is not disturbed by another file", async () => {
    const view = await openedView();

    // The content on disk changes, but a completely different file is
    // reported. If the view redrew anyway, the new text would be on screen —
    // it must not be.
    files[MT_PATH].content = chapter("DARF NICHT ERSCHEINEN");
    fire("modify", file("Notes/irgendwas.md"));
    await new Promise((r) => setTimeout(r, 40));

    expect(textInTree((view as any).bodyEl)).toContain("NEUER VERS AUS MATTHAEUS");
    expect(textInTree((view as any).bodyEl)).not.toContain("DARF NICHT ERSCHEINEN");
  });
});



/*
 * What the selection menu hangs on.
 *
 * It hung on `mouseup` on the verse text alone. On the phone there is no such
 * thing while selecting: there you select with a long press and then drag two
 * handles, the handles belong to the operating system, and the release does
 * not reach the page as a mouse event. Only `selectionchange` on the document
 * is reported.
 *
 * The result: menu 2 never appeared on mobile — „Notiz aus Auswahl“ and
 * „Mit Quellenangabe kopieren“ were simply unreachable. It went unnoticed because nobody selects with a touch while
 * developing.
 */
describe("BibleReaderView — what the text selection hangs on", () => {
  async function openFence() {
    const view = new BibleReaderView(
      { app } as any,
      {
        settings: () => mergeSettings(undefined),
        indexer,
        media,
        excludeFolder: async () => {},
      },
    );
    (view as any).app = app;
    await view.onOpen();
    await view.gotoPosition(MATTHEW, 1, null);
    return view;
  }

  it("listens for mouseup on the verse text and selectionchange on the document", async () => {
    const view = await openFence();
    const registered = (view as any).domEreignisse as { target: unknown; typ: string }[];
    const typen = registered.map((e) => e.typ);

    expect(typen, "the mouse route").toContain("mouseup");
    expect(typen, "the finger route").toContain("selectionchange");

    // And each on the right target: the verse text for the mouse, the document
    // for the selection — `selectionchange` only fires there.
    const mouseup = registered.find((e) => e.typ === "mouseup");
    const selection = registered.find((e) => e.typ === "selectionchange");
    expect(mouseup?.target).toBe((view as any).bodyEl);
    expect(selection?.target).toBe((view as any).contentEl.ownerDocument);

    await view.onClose();
  });

  it("drops the debounced check again on close", async () => {
    const view = await openFence();

    // Like dragging the selection handles: reported many times, checked once.
    const selection = ((view as any).domEreignisse as { typ: string; target: unknown }[]).find(
      (e) => e.typ === "selectionchange",
    );
    expect(selection).toBeDefined();

    await view.onClose();
    expect((view as any).selectionPending, "no timer is left behind").toBe(null);
  });
});
