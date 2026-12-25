import { readStyles } from "../__tests__/support/styles";
import { describe, it, expect, vi } from "vitest";
import { StudyPane } from "../../src/views/StudyPane";
import { BibleReaderView } from "../../src/views/BibleReaderView";
import { El } from "../__tests__/support/fakedom";
import { TFile } from "../__tests__/support/obsidian-stub";
import { mergeSettings } from "../../src/core/settings";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";

const MOSE = BIBLE_BOOKS[0];

function allWithClass(root: El, cls: string): El[] {
  const hits: El[] = [];
  const walk = (el: El) => {
    if (el.cls.split(/\s+/).includes(cls)) hits.push(el);
    for (const child of el.children) walk(child);
  };
  walk(root);
  return hits;
}

function createStudyHarness() {
  const container = new El();
  const noteFile = Object.assign(new TFile(), { path: "Notes/1. Mose 49-14.md" });

  const app: any = {
    vault: {
      getAbstractFileByPath: () => noteFile,
      cachedRead: async () => "# 1. Mose 49:14\nNotiztext",
      process: async () => {},
      create: async () => noteFile,
      getResourcePath: () => "",
    },
    metadataCache: { getFirstLinkpathDest: () => null, getFileCache: () => null },
    workspace: { requestSaveLayout: () => {} },
  };

  const indexer: any = {
    countFor: () => 1,
    notesFor: () => [{ file: noteFile }],
    chapterMentionsFor: () => [], mentionsFor: () => [],
    onUpdate: () => () => {},
  };

  const media: any = {
    forVerse: () => [],
    resolve: () => null,
  };

  const settings = mergeSettings(undefined);

  const pane = new StudyPane(
    app,
    container as unknown as HTMLElement,
    () => settings,
    indexer,
    (v: number) => `Vers ${v} Text aus der Bibel`,
    media,
    async () => {},
  );

  return { pane, container, app };
}

describe("desktop verse context menu affordance", () => {
  it("reader view verse numbers carry the clear action tooltip", async () => {
    const chapterMarkdown = `# 1. Mose 1\n\n###### 1\nVers eins.\n\n###### 2\nVers zwei.\n\n###### 3\nVers drei.\n`;
    const app: any = {
      vault: {
        on: () => ({}),
        getAbstractFileByPath: (p: string) => {
          const f = new TFile();
          f.path = p;
          return f;
        },
        cachedRead: () => Promise.resolve(chapterMarkdown),
      },
      metadataCache: { getFirstLinkpathDest: () => null },
      workspace: { requestSaveLayout: () => {} },
    };
    const indexer: any = { countFor: () => 0, notesFor: () => [], chapterMentionsFor: () => [], mentionsFor: () => [], onUpdate: () => () => {} };
    const media: any = { forVerse: () => [], resolve: () => null };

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

    const root = (view as any).contentEl as El;
    const verseNums = root.querySelectorAll(".bsc-verse-num");
    expect(verseNums).toHaveLength(3);
    verseNums.forEach((num, idx) => {
      expect(num.getAttribute("aria-label")).toBe(`Vers ${idx + 1} · Klick: Menü`);
    });
  });

  it("study pane header houses 3-dot action button beside verse reference title", async () => {
    const { pane, container } = createStudyHarness();
    const menuButtons = allWithClass(container, "bsc-study-menu-btn");
    expect(menuButtons).toHaveLength(1);

    const btn = menuButtons[0];
    expect(btn.getAttribute("aria-label")).toBe("Aktionen zum Vers");
    // Initially hidden when no verse is selected
    expect(btn.cls.split(/\s+/)).toContain("is-hidden");

    // Select verse: button is surfaced
    await pane.setVerse(MOSE, 49, 14);
    expect(btn.cls.split(/\s+/)).not.toContain("is-hidden");

    // Deselect verse: button is hidden again
    await pane.setVerse(MOSE, 49, null);
    expect(btn.cls.split(/\s+/)).toContain("is-hidden");
  });

  it("clicking the 3-dot menu button opens menu with copy, media, and link actions", async () => {
    const { pane, container } = createStudyHarness();
    await pane.setVerse(MOSE, 49, 14);

    const [btn] = allWithClass(container, "bsc-study-menu-btn");
    expect(btn).toBeDefined();

    // Spy on copyToClipboard
    const clipboardSpy = vi.spyOn(pane as any, "copyToClipboard").mockImplementation(async () => {});

    // Simulate clicking the menu button
    const clickEvent = { stopPropagation: () => {}, clientX: 100, clientY: 200 } as unknown as MouseEvent;
    (btn.onclick as ((e: any) => void) | null)?.(clickEvent);

    // Call openVerseActionMenu directly to test generated menu items
    let menuInstance: any = null;
    const MenuModule = await import("../__tests__/support/obsidian-stub");
    const origAddItem = MenuModule.Menu.prototype.addItem;
    vi.spyOn(MenuModule.Menu.prototype, "addItem").mockImplementation(function (this: any, cb: any) {
      menuInstance = this;
      return origAddItem.call(this, cb);
    });

    (pane as any).openVerseActionMenu(clickEvent);

    expect(menuInstance).not.toBeNull();
    // The reader's verse menu, entry for entry and in its order.
    const titles = menuInstance.items.map((i: any) => i.title);
    expect(titles).toEqual([
      "Mit Quellenangabe kopieren",
      "Datei oder Bild anhängen",
      "Link kopieren",
    ]);

    // Click "Link kopieren"
    const linkItem = menuInstance.items.find((i: any) => i.title === "Link kopieren");
    linkItem.onClickHandler();
    expect(clipboardSpy).toHaveBeenCalledWith(
      expect.stringContaining("[["),
      expect.stringContaining("Kopiert:"),
    );

    // Click "Mit Quellenangabe kopieren"
    const quoteItem = menuInstance.items.find((i: any) => i.title === "Mit Quellenangabe kopieren");
    quoteItem.onClickHandler();
    expect(clipboardSpy).toHaveBeenCalledWith(
      expect.stringContaining("„Vers 14 Text aus der Bibel“ — 1. Mose 49:14"),
      expect.stringContaining("Vers 14 mit Quellenangabe kopiert."),
    );
  });

  it("right-clicking the title element triggers the action menu", async () => {
    const { pane, container } = createStudyHarness();
    await pane.setVerse(MOSE, 49, 14);

    const [titleEl] = allWithClass(container, "bsc-study-ref");
    expect(titleEl).toBeDefined();

    let menuOpened = false;
    (pane as any).openVerseActionMenu = () => {
      menuOpened = true;
    };

    const contextEvent = {
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
      clientX: 50,
      clientY: 50,
    };

    titleEl.fire("contextmenu", contextEvent);
    expect(contextEvent.preventDefault).toHaveBeenCalled();
    expect(menuOpened).toBe(true);
  });

  it("styles.css keeps the menu button beside the title and declares the hover affordance", async () => {
    const css = readStyles();

    // The kicker is read by assistive tech only; the button sits right behind the title.
    expect(css).toMatch(/\.bsc-study-head \.bsc-view-head-labels\s*\{[^}]*display:\s*flex/);
    expect(css).toMatch(/\.bsc-study-head \.bsc-view-head-labels\s*\{[^}]*flex-wrap:\s*wrap/);
    expect(css).toMatch(/\.bsc-study-head \.bsc-view-head-labels\s*\{[^}]*column-gap:\s*6px/);
    expect(css).toMatch(/\.bsc-study-head \.bsc-view-head-kicker\s*\{[^}]*clip-path:\s*inset\(50%\)/);

    // Verse number hover affordances
    expect(css).toMatch(/\.bsc-verse\.is-hovered \.bsc-verse-num\s*\{[^}]*background:/);
    expect(css).toMatch(/\.bsc-verse-num:hover\s*\{[^}]*background:\s*var\(--bsc-accent-text\)/);
    expect(css).toMatch(/\.bsc-verse-num:hover\s*\{[^}]*box-shadow:/);
  });
});


describe("study pane — copying without a clipboard", () => {
  it("does not claim „Kopiert“ when nothing reached the clipboard", async () => {
    vi.stubGlobal("navigator", {});
    (globalThis as any).__notices = [];
    const { pane } = createStudyHarness();
    await pane.setVerse(MOSE, 49, 14);
    await (pane as any).copyToClipboard("[[1. Mose 49#14]]", "Kopiert: 1Mo 49:14");
    const notices = (globalThis as any).__notices as string[];
    expect(notices.some((n) => n.startsWith("Kopiert"))).toBe(false);
    expect(notices.some((n) => n.startsWith("Der Text wurde nicht in die Zwischenablage kopiert."))).toBe(true);
    vi.unstubAllGlobals();
  });
});
