import { readStyles } from "../__tests__/support/styles";
import { describe, it, expect, afterEach, vi } from "vitest";
import { BibleReaderView } from "../../src/views/BibleReaderView";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { makeServices } from "../__tests__/support/services";
import { TFile } from "obsidian";
import { hidePopover } from "../../src/ui/Popover";

const MOSE = BIBLE_BOOKS[0]; // 1. Mose

const THREE_VERSES_CHAPTER = `# 1. Mose 1

***

###### 1
Erster Beispielvers im Testkapitel eins.

###### 2
Die Erde aber war formlos und öde.

###### 3
Da sprach Gott: Es werde Licht!
`;

let currentChapterContent = THREE_VERSES_CHAPTER;

const app: any = {
  vault: {
    on: () => ({}),
    getAbstractFileByPath: (p: string) => {
      const f = new TFile();
      f.path = p;
      return f;
    },
    cachedRead: () => Promise.resolve(currentChapterContent),
    read: () => Promise.resolve(currentChapterContent),
    process: async (_f: any, fn: (c: string) => string) => {
      currentChapterContent = fn(currentChapterContent);
      return currentChapterContent;
    },
  },
  metadataCache: {
    getFirstLinkpathDest: () => null,
    getFileCache: () => ({ headings: [1, 2, 3].map((n) => ({ level: 6, heading: String(n) })) }),
  },
  workspace: { requestSaveLayout: () => {} },
};

const indexer: any = {
  countFor: () => 0,
  notesFor: () => [],
  chapterMentionsFor: () => [], mentionsFor: () => [],
  onUpdate: () => () => {},
};
const media: any = { forVerse: () => [], resolve: () => null };

async function buildView() {
  const leaf: any = { app };
  const view = new BibleReaderView(leaf, makeServices({ indexer, media }));
  (view as any).app = app;
  await view.onOpen();
  await view.gotoPosition(MOSE, 1, null);
  return view;
}

function makeKeyEvent(key: string, opts: Partial<KeyboardEvent> = {}): any {
  return {
    key,
    code: opts.code ?? (key === "k" ? "KeyK" : key === "j" ? "KeyJ" : key),
    metaKey: opts.metaKey ?? false,
    ctrlKey: opts.ctrlKey ?? false,
    altKey: opts.altKey ?? false,
    shiftKey: opts.shiftKey ?? false,
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    ...opts,
  };
}

describe("BibleReaderView — power-user keyboard shortcuts", () => {
  afterEach(() => {
    hidePopover();
    delete (globalThis as any).__openModals;
    delete (globalThis as any).__notices;
    currentChapterContent = THREE_VERSES_CHAPTER;
  });

  it("steps to the next verse with 'j' and 'ArrowDown'", async () => {
    const view = await buildView();
    expect(view.getActiveVerse()).toBeNull();

    // First press of 'j' activates verse 1
    const e1 = makeKeyEvent("j");
    (view as any).fireDomEvent("keydown", e1);
    expect(e1.defaultPrevented).toBe(true);
    expect(view.getActiveVerse()).toBe(1);

    // Second press of 'j' activates verse 2
    const e2 = makeKeyEvent("j");
    (view as any).fireDomEvent("keydown", e2);
    expect(view.getActiveVerse()).toBe(2);

    // ArrowDown activates verse 3
    const e3 = makeKeyEvent("ArrowDown");
    (view as any).fireDomEvent("keydown", e3);
    expect(view.getActiveVerse()).toBe(3);

    // Pressing 'j' at the last verse stays at verse 3
    const e4 = makeKeyEvent("j");
    (view as any).fireDomEvent("keydown", e4);
    expect(view.getActiveVerse()).toBe(3);
  });

  it("steps to the previous verse with 'k' and 'ArrowUp'", async () => {
    const view = await buildView();
    await view.gotoPosition(MOSE, 1, 3);
    expect(view.getActiveVerse()).toBe(3);

    // 'k' steps back to verse 2
    const e1 = makeKeyEvent("k");
    (view as any).fireDomEvent("keydown", e1);
    expect(e1.defaultPrevented).toBe(true);
    expect(view.getActiveVerse()).toBe(2);

    // ArrowUp steps back to verse 1
    const e2 = makeKeyEvent("ArrowUp");
    (view as any).fireDomEvent("keydown", e2);
    expect(e2.defaultPrevented).toBe(true);
    expect(view.getActiveVerse()).toBe(1);

    // Pressing 'k' at verse 1 stays at verse 1
    const e3 = makeKeyEvent("k");
    (view as any).fireDomEvent("keydown", e3);
    expect(view.getActiveVerse()).toBe(1);
  });

  it("marks a passage across chapters from its first verse to the end of that chapter", async () => {
    const view = await buildView();
    await view.gotoRef({ book: MOSE, chapter: 1, startVerse: 2, endVerse: 1, endChapter: 2 });
    expect((view as any).activeVerseRange).toEqual({ start: 2, end: 3 });
  });

  it("lists the places „Zurück“ knows, newest first, and goes straight to one of them", async () => {
    const { Menu } = await import("obsidian");
    const shown: any[] = [];
    const original = Menu.prototype.showAtMouseEvent;
    Menu.prototype.showAtMouseEvent = function (this: any) {
      shown.push(this);
      return this;
    };
    try {
      const view = await buildView();
      await view.gotoPosition(MOSE, 2, 1);
      await view.gotoPosition(MOSE, 3, 2);
      await view.gotoPosition(MOSE, 4, null);
      (view as any).showHistory({ preventDefault() {} });
      const titles = shown[0].items.map((item: any) => item.title);
      expect(titles).toEqual(["1. Mose 3:2", "1. Mose 2:1", "1. Mose 1"]);

      shown[0].items[1].onClickHandler();
      await vi.waitFor(() => expect((view as any).chapter).toBe(2));
      expect((view as any).history.map((p: any) => p.label)).toEqual(["1. Mose 1"]);
    } finally {
      Menu.prototype.showAtMouseEvent = original;
    }
  });

  it("turns the chapter with the left and right arrow keys", async () => {
    const view = await buildView();
    // Only the view's own listener: the width handle listens for the same keys,
    // but only while it has the focus, which the stub cannot tell apart.
    const press = (key: string) => {
      const event = makeKeyEvent(key);
      for (const e of (view as any).domEreignisse)
        if (e.typ === "keydown" && e.target === (view as any).contentEl) e.callback(event);
      return event;
    };
    expect(press("ArrowRight").defaultPrevented).toBe(true);
    await vi.waitFor(() => expect((view as any).chapter).toBe(2));

    press("ArrowLeft");
    await vi.waitFor(() => expect((view as any).chapter).toBe(1));

    // At the very start there is no chapter before; nothing happens.
    press("ArrowLeft");
    await new Promise((r) => setTimeout(r, 0));
    expect((view as any).chapter).toBe(1);
  });

  it("focuses the omnibox with '/' and 'Mod+K'", async () => {
    const view = await buildView();
    const omni = (view as any).omniEl;
    let focused = false;
    omni.focus = () => { focused = true; };

    // '/' focuses omnibox
    const eSlash = makeKeyEvent("/");
    (view as any).fireDomEvent("keydown", eSlash);
    expect(eSlash.defaultPrevented).toBe(true);
    expect(focused).toBe(true);

    focused = false;
    // Mod+K focuses omnibox
    const eModK = makeKeyEvent("k", { metaKey: true });
    (view as any).fireDomEvent("keydown", eModK);
    expect(eModK.defaultPrevented).toBe(true);
    expect(focused).toBe(true);
  });

  it("Escape in the omnibox closes it: clears the text, drops the focus, goes no further", async () => {
    const view = await buildView();
    const omni = (view as any).omniEl;
    const wrapper = (omni.parent ?? omni.parentElement) as any;
    let blurred = false;
    omni.blur = () => { blurred = true; };
    omni.value = "1Mo 49:14";
    wrapper?.addClass?.("has-value");
    let stopped = false;

    omni.fire("keydown", { key: "Escape", stopPropagation: () => { stopped = true; }, preventDefault() {} });

    expect(omni.value).toBe("");
    expect(blurred).toBe(true);
    expect(stopped, "Obsidian's own Escape handling must not also run").toBe(true);
    expect(wrapper?.hasClass?.("has-value") ?? false).toBe(false);
  });

  it("does not bring a dismissed selection menu back on the next mouse release", async () => {
    const view = await buildView();
    const v = view as any;
    let shown = 0;
    v.showMenu = () => { shown++; };
    v.verseAt = () => 1;
    let collapsed = false;
    const range = { getBoundingClientRect: () => ({}) };
    const selection = {
      get isCollapsed() { return collapsed; },
      anchorNode: {}, anchorOffset: 0, focusNode: {}, focusOffset: 5,
      toString: () => "Anfang",
      getRangeAt: () => range,
    };
    Object.defineProperty(v, "win", { value: { getSelection: () => selection, setTimeout, clearTimeout } });

    v.checkSelection();
    expect(shown, "offered once").toBe(1);

    // The user clicks beside the menu: it closes, but the selection stays.
    hidePopover();
    v.checkSelection();
    expect(shown, "not offered again for the same selection").toBe(1);

    // After the selection is gone, the same words may open it again.
    collapsed = true;
    v.checkSelection();
    collapsed = false;
    v.checkSelection();
    expect(shown).toBe(2);
  });

  it("a selection over two verses offers the quote for both", async () => {
    const view = await buildView();
    const v = view as any;
    const menus: any[] = [];
    v.showMenu = (entries: any[]) => menus.push(entries);
    // Dragged upwards: the anchor in verse 3, the focus in verse 2.
    v.verseAt = (node: { verse: number }) => node.verse;
    const selection = {
      isCollapsed: false,
      anchorNode: { verse: 3 }, focusNode: { verse: 2 },
      rangeCount: 0,
      toString: () => "Ende von zwei\nAnfang von drei",
      getRangeAt: () => ({ getBoundingClientRect: () => ({}) }),
      removeAllRanges() {},
    };
    Object.defineProperty(v, "win", { value: { getSelection: () => selection, setTimeout, clearTimeout } });
    let copied = "";
    v.copyToClipboard = (text: string) => (copied = text);

    v.checkSelection();

    expect(menus).toHaveLength(1);
    menus[0].find((e: any) => e.icon === "copy").run();
    expect(copied).toBe("„Ende von zwei Anfang von drei“ — 1. Mose 1:2, 3");
  });

  it("a click on a verse number selects the verse and opens its menu", async () => {
    const view = await buildView();
    const v = view as any;
    const opened: number[] = [];
    v.showVerseMenu = (n: number) => opened.push(n);
    const nums = (v.contentEl as any).querySelectorAll(".bsc-verse-num");

    await nums[1].onclick({ stopPropagation() {} });

    expect(opened).toEqual([2]);
    expect(view.getActiveVerse()).toBe(2);
  });

  it("ignores shortcuts while user is editing text in an input or textarea", async () => {
    const view = await buildView();
    const inputEl = { tag: "input", tagName: "INPUT" };

    const eJ = makeKeyEvent("j", { target: inputEl } as any);
    (view as any).fireDomEvent("keydown", eJ);
    expect(eJ.defaultPrevented).toBe(false);
    expect(view.getActiveVerse()).toBeNull();

    const eSlash = makeKeyEvent("/", { target: inputEl } as any);
    (view as any).fireDomEvent("keydown", eSlash);
    expect(eSlash.defaultPrevented).toBe(false);
  });

  it("registers reader shortcuts in view scope", async () => {
    const view = await buildView();
    const registered = (view as any).scope?.registered ?? [];
    const keys = registered.map((r: any) => r.key);

    expect(keys).toContain("j");
    expect(keys).toContain("k");
    expect(keys).toContain("ArrowDown");
    expect(keys).toContain("ArrowUp");
    expect(keys).toContain("/");
    expect(keys).toContain("?");
    expect(keys).toContain("Escape");
  });

  it("opens the shortcuts modal on '?'", async () => {
    const view = await buildView();
    let modalOpened = false;
    view.openShortcutsModal = () => { modalOpened = true; };

    const eQ = makeKeyEvent("?");
    (view as any).fireDomEvent("keydown", eQ);
    expect(eQ.defaultPrevented).toBe(true);
    expect(modalOpened).toBe(true);
  });

  it("clears active verse on 'Escape'", async () => {
    const view = await buildView();
    await view.gotoPosition(MOSE, 1, 2);
    expect(view.getActiveVerse()).toBe(2);

    const eEsc = makeKeyEvent("Escape");
    (view as any).fireDomEvent("keydown", eEsc);
    expect(eEsc.defaultPrevented).toBe(true);
    expect(view.getActiveVerse()).toBeNull();
  });

  it("copies verse citation on 'c' when verse is active", async () => {
    const view = await buildView();
    await view.gotoPosition(MOSE, 1, 1);
    expect(view.getActiveVerse()).toBe(1);

    let copiedText = "";
    (view as any).copyToClipboard = (text: string) => {
      copiedText = text;
    };

    const eC = makeKeyEvent("c");
    (view as any).fireDomEvent("keydown", eC);
    expect(eC.defaultPrevented).toBe(true);
    expect(copiedText).toContain("Erster Beispielvers im Testkapitel eins");
    expect(copiedText).toContain("1. Mose 1:1");
  });

  it("renders omnibox badge and nav shortcuts button", async () => {
    const view = await buildView();
    const omniWrapper = (view as any).contentEl.querySelector(".bsc-omnibox");
    expect(omniWrapper).not.toBeNull();
    const badge = omniWrapper.querySelector(".bsc-omnibox-badge");
    expect(badge).not.toBeNull();
    expect(badge.textContent).toBe("/");

    const shortcutsBtn = (view as any).contentEl.querySelector(".bsc-nav-shortcuts");
    expect(shortcutsBtn).not.toBeNull();
    expect(shortcutsBtn.getAttribute("aria-label")).toBe("Tastenkürzel (Kürzel: ?)");
  });

  it("shows the shortcut cues above the verses, not in the chapter footer", async () => {
    const view = await buildView();
    const content = (view as any).contentEl;
    const footer = content.querySelector(".bsc-chapter-footer");
    expect(footer).not.toBeNull();
    expect(footer.querySelector(".bsc-chapter-cues")).toBeNull();

    const cues = content.querySelector(".bsc-chapter-cues");
    expect(cues).not.toBeNull();
    // One quiet line: the gesture and the way to all shortcuts, no row of keys.
    expect(cues.textContent).toContain("Menü");
    expect(cues.textContent).toContain("Tastenkürzel");
    expect(cues.textContent).not.toContain("Sprung");
    expect(cues.textContent).not.toContain("Markieren");

    const helpBtn = cues.querySelector(".bsc-footer-help-btn");
    expect(helpBtn).not.toBeNull();
    expect(helpBtn.getAttribute("aria-label")).toContain("Tastenkürzel");
  });

  describe("verse click and the shortcut cues", () => {
    const verseEl = (view: any, n: number) => view.contentEl.querySelector(`.bsc-verse[data-verse="${n}"]`);
    const popoverOpen = (view: any) => view.contentEl.ownerDocument.body.querySelector(".bsc-popover") !== null;

    it("a second click on the active verse opens its menu; the first only activates", async () => {
      const view = await buildView();
      const v = view as any;
      await v.setActiveVerse(2);
      verseEl(v, 3).fire("click", { detail: 1 });
      expect(popoverOpen(v)).toBe(false);
      verseEl(v, 3).fire("click", { detail: 1 });
    });

    it("clicking start verse of an active range clears the range first, and a second click opens the menu", async () => {
      const view = await buildView();
      const v = view as any;
      await v.gotoPosition(MOSE, 1, 1, 3);
      expect(v.activeVerseRange).toEqual({ start: 1, end: 3 });
      expect(v.activeVerse).toBe(1);

      // First click on verse 1: collapses the range to verse 1, does not open popover
      verseEl(v, 1).fire("click", { detail: 1 });
      expect(v.activeVerseRange).toBeNull();
      expect(v.activeVerse).toBe(1);
      expect(popoverOpen(v)).toBe(false);

      // Second click on verse 1: now opens menu
      verseEl(v, 1).fire("click", { detail: 1 });
      expect(popoverOpen(v)).toBe(true);
    });

    it("clicking another verse in an active range clears the range and activates that verse", async () => {
      const view = await buildView();
      const v = view as any;
      await v.gotoPosition(MOSE, 1, 1, 3);
      expect(v.activeVerseRange).toEqual({ start: 1, end: 3 });

      verseEl(v, 2).fire("click", { detail: 1 });
      expect(v.activeVerseRange).toBeNull();
      expect(v.activeVerse).toBe(2);
      expect(popoverOpen(v)).toBe(false);
    });

    it("the click that dismissed the menu does not reopen it", async () => {
      const view = await buildView();
      const v = view as any;
      await v.setActiveVerse(2);
      v.menuOpenAtPress = true;
      verseEl(v, 2).fire("click", { detail: 1 });
      expect(popoverOpen(v)).toBe(false);
    });

    it("the mouse press a tap emulates does not reset the flag", async () => {
      const view = await buildView();
      const v = view as any;
      const doc = v.contentEl.ownerDocument;
      doc.body.createDiv({ cls: "bsc-popover" });
      try {
        v.fireDomEvent("touchstart", { touches: [] });
        expect(v.menuOpenAtPress).toBe(true);
        doc.body.children.length = 0; // the popover closed on touchstart
        v.fireDomEvent("mousedown", {});
        expect(v.menuOpenAtPress, "emulated mousedown is not a new press").toBe(true);
      } finally {
        doc.body.children.length = 0;
      }
    });

    it("the second click of a double-click opens no menu", async () => {
      const view = await buildView();
      const v = view as any;
      await v.setActiveVerse(2);
      verseEl(v, 2).fire("click", { detail: 2 });
      expect(popoverOpen(v)).toBe(false);
    });

    it("the close button removes the cues, persists, and re-lays out the note markers", async () => {
      const view = await buildView();
      const v = view as any;
      let laidOut = 0;
      v.layoutNoteMarkers = () => { laidOut++; };
      const shared = v.settings();
      v.settings = () => shared;
      const cues = v.contentEl.querySelector(".bsc-chapter-cues");
      cues.querySelector(".bsc-cues-close").onclick();
      expect(shared.shortcutsLearned).toBe(true);
      expect(v.contentEl.querySelector(".bsc-chapter-cues")).toBeNull();
      expect(laidOut).toBe(1);
    });

    it("a plain key press that ends the cues re-lays out the note markers", async () => {
      const view = await buildView();
      const v = view as any;
      let laidOut = 0;
      v.layoutNoteMarkers = () => { laidOut++; };
      v.markShortcutsLearned(makeKeyEvent("j"));
      expect(v.contentEl.querySelector(".bsc-chapter-cues")).toBeNull();
      expect(laidOut).toBe(1);
    });

    it("on iPad and phone only the touch hint and the close button stay — keys come back with a keyboard", async () => {
      const css = readStyles();
      expect(css).not.toMatch(/\.is-mobile \.bsc-chapter-cues\s*[,{]/);
      expect(css).toMatch(/\.is-mobile \.bsc-chapter-cues \.bsc-cue-touch\s*\{[^}]*display:\s*inline-flex/);
      expect(css).toMatch(/\.is-mobile \.bsc-reader:not\(\.has-keyboard\) \.bsc-chapter-cues \.bsc-cue-keys/);
      expect(css).toMatch(/\.is-mobile \.bsc-reader:not\(\.has-keyboard\) \.bsc-nav-shortcuts/);
    });

    it("marks the reader as having a keyboard on the first key press", async () => {
      const view = await buildView();
      expect((view as any).contentEl.hasClass("has-keyboard")).toBe(false);
      view.handleKeyDown(makeKeyEvent("x"));
      expect((view as any).contentEl.hasClass("has-keyboard")).toBe(true);
    });
  });

  it("registers neither undo nor colour keys any more — the Bible text is never written", async () => {
    const view = await buildView();
    const registered = (view as any).scope?.registered ?? [];
    const keys = registered.map((r: any) => r.key);

    expect(keys).not.toContain("z");
    expect(keys).not.toContain("1");
    expect(keys).not.toContain("6");
  });
});
