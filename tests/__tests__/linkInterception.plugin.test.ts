import { describe, it, expect, afterEach } from "vitest";
import BibleStudyCompanionPlugin from "../../src/main";
import { BIBLE_VIEW_TYPE, BibleReaderView } from "../../src/views/BibleReaderView";

afterEach(() => {
  delete (globalThis as any).document;
});

type Where = "left" | "right" | "tab";

interface NavigationCall {
  book: string;
  chapter: number;
  verse: number | null;
}

function pluginHarness() {
  const leftSplit = { id: "left" };
  const rightSplit = { id: "right" };
  const rootSplit = { id: "root" };
  const roots: Record<Where, unknown> = { left: leftSplit, right: rightSplit, tab: rootSplit };

  const opened: Where[] = [];
  const revealed: Where[] = [];
  const navigated: NavigationCall[] = [];
  const leaves: any[] = [];

  const createViewMock = () => {
    const view = Object.create(BibleReaderView.prototype);
    view.isBibleView = true;
    view.gotoPosition = async (book: any, chapter: number, verse: number | null) => {
      navigated.push({
        book: typeof book === "string" ? book : book.shortName,
        chapter,
        verse,
      });
    };
    return view;
  };

  const leafFor = (where: Where) => {
    const leaf: any = {
      where,
      view: null as unknown,
      getRoot: () => roots[where],
      setViewState: async (state: { type: string }) => {
        if (state.type !== BIBLE_VIEW_TYPE) return;
        leaf.view = createViewMock();
        opened.push(where);
        leaves.push(leaf);
      },
    };
    return leaf;
  };

  let clickHandler: ((event: any) => void) | null = null;
  const workspaceEvents: Record<string, ((event: any) => void)[]> = {};
  const mockDoc: any = { isMockDoc: true };
  (globalThis as any).document = mockDoc;

  const app: any = {
    vault: { on: () => ({}), getMarkdownFiles: () => [], getAbstractFileByPath: () => null },
    workspace: {
      leftSplit,
      rightSplit,
      rootSplit,
      on: (name: string, handler: any) => {
        workspaceEvents[name] = workspaceEvents[name] || [];
        workspaceEvents[name].push(handler);
        return {};
      },
      onLayoutReady: (cb: () => void) => cb(),
      getLeavesOfType: (type: string) => (type === BIBLE_VIEW_TYPE ? leaves : []),
      revealLeaf: async (leaf: { where: Where }) => {
        revealed.push(leaf.where);
      },
      getRightLeaf: () => leafFor("right"),
      getLeftLeaf: () => leafFor("left"),
      getLeaf: () => leafFor("tab"),
      requestSaveLayout: () => {},
    },
    metadataCache: { getFileCache: () => null },
  };

  const plugin = new BibleStudyCompanionPlugin(app, {} as any);
  Object.assign(plugin as any, {
    app,
    loadData: async () => null,
    saveData: async () => {},
    addRibbonIcon: () => ({ addEventListener() {} }),
    addCommand: () => {},
    addSettingTab: () => {},
    registerView: () => {},
    registerEvent: () => {},
    registerMarkdownPostProcessor: () => {},
    registerEditorExtension: () => {},
    registerDomEvent: (_target: any, type: string, handler: any) => {
      if (type === "click") {
        clickHandler = handler;
      }
    },
    register: () => {},
  });

  return {
    plugin,
    opened,
    revealed,
    navigated,
    leaves,
    createViewMock,
    getClickHandler: () => clickHandler,
    triggerWorkspaceEvent: (name: string, data: any) => {
      for (const h of workspaceEvents[name] || []) h(data);
    },
  };
}

function createMockLinkElement(targetText: string, isFrontmatter = true): any {
  const attributes: Record<string, string> = { "data-href": targetText };
  const classes = new Set(
    isFrontmatter
      ? ["metadata-link-inner", "internal-link"]
      : ["internal-link"],
  );

  const el: any = {
    tagName: isFrontmatter ? "DIV" : "A",
    classList: {
      contains: (cls: string) => classes.has(cls),
    },
    getAttribute: (attr: string) => attributes[attr] ?? null,
    parentElement: null,
    closest: (selector: string) => {
      if (isFrontmatter && selector.includes(".metadata-link-inner[data-href]")) {
        return el;
      }
      if (!isFrontmatter && selector.includes("a.internal-link")) {
        return el;
      }
      if (selector.includes("[data-href].internal-link")) {
        return el;
      }
      return null;
    },
  };
  return el;
}

function createMockEvent(target: any, overrides: Record<string, any> = {}) {
  let defaultPrevented = false;
  let propagationStopped = false;

  return {
    target,
    button: 0,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    preventDefault: () => {
      defaultPrevented = true;
    },
    stopPropagation: () => {
      propagationStopped = true;
    },
    get defaultPrevented() {
      return defaultPrevented;
    },
    get propagationStopped() {
      return propagationStopped;
    },
    ...overrides,
  };
}

describe("Plugin Link Interception", () => {
  it("US1: intercepts frontmatter verse link click when reader is open and navigates to verse", async () => {
    const h = pluginHarness();
    await h.plugin.onload();

    // Pre-open Bible view in right sidebar
    await h.plugin.openBible("right");
    expect(h.leaves.length).toBe(1);

    const clickHandler = h.getClickHandler();
    expect(clickHandler).not.toBeNull();

    const linkEl = createMockLinkElement("1. Mose 49#14", true);
    const event = createMockEvent(linkEl);

    clickHandler!(event);

    // Should prevent Obsidian from opening note tab
    expect(event.defaultPrevented).toBe(true);
    expect(event.propagationStopped).toBe(true);

    // Yield microtasks for async showRef
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(h.navigated).toEqual([
      { book: "1Mo", chapter: 49, verse: 14 },
    ]);
  });

  it("US2: intercepts frontmatter verse link when reader is closed, opens view, and navigates", async () => {
    const h = pluginHarness();
    await h.plugin.onload();

    // Leaves are empty initially
    expect(h.leaves.length).toBe(0);

    const clickHandler = h.getClickHandler();
    expect(clickHandler).not.toBeNull();

    const linkEl = createMockLinkElement("Matthäus 24#14", true);
    const event = createMockEvent(linkEl);

    clickHandler!(event);

    expect(event.defaultPrevented).toBe(true);
    expect(event.propagationStopped).toBe(true);

    await new Promise((resolve) => setTimeout(resolve, 10));

    // Reader view should have been opened
    expect(h.opened.length).toBe(1);
    expect(h.navigated).toEqual([
      { book: "Mt", chapter: 24, verse: 14 },
    ]);
  });

  it("US3: does not intercept non-scripture frontmatter links", async () => {
    const h = pluginHarness();
    await h.plugin.onload();
    await h.plugin.openBible("right");

    const clickHandler = h.getClickHandler();
    const nonBibleLink = createMockLinkElement("Meeting Notes 2026-09-14", true);
    const event = createMockEvent(nonBibleLink);

    clickHandler!(event);

    expect(event.defaultPrevented).toBe(false);
    expect(event.propagationStopped).toBe(false);
    expect(h.navigated).toHaveLength(0);
  });

  it("US3: does not intercept when modifier keys are pressed", async () => {
    const h = pluginHarness();
    await h.plugin.onload();
    await h.plugin.openBible("right");

    const clickHandler = h.getClickHandler();
    const linkEl = createMockLinkElement("1. Mose 49#14", true);

    // Ctrl click
    const ctrlEvent = createMockEvent(linkEl, { ctrlKey: true });
    clickHandler!(ctrlEvent);
    expect(ctrlEvent.defaultPrevented).toBe(false);

    // Cmd / Meta click
    const metaEvent = createMockEvent(linkEl, { metaKey: true });
    clickHandler!(metaEvent);
    expect(metaEvent.defaultPrevented).toBe(false);

    // Alt click
    const altEvent = createMockEvent(linkEl, { altKey: true });
    clickHandler!(altEvent);
    expect(altEvent.defaultPrevented).toBe(false);

    // Shift click
    const shiftEvent = createMockEvent(linkEl, { shiftKey: true });
    clickHandler!(shiftEvent);
    expect(shiftEvent.defaultPrevented).toBe(false);

    // Secondary button
    const rightClickEvent = createMockEvent(linkEl, { button: 2 });
    clickHandler!(rightClickEvent);
    expect(rightClickEvent.defaultPrevented).toBe(false);

    expect(h.navigated).toHaveLength(0);
  });

  it("US3: does not intercept when openLinksInBibleView setting is false", async () => {
    const h = pluginHarness();
    await h.plugin.onload();
    h.plugin.settings.openLinksInBibleView = false;
    await h.plugin.openBible("right");

    const clickHandler = h.getClickHandler();
    const linkEl = createMockLinkElement("1. Mose 49#14", true);
    const event = createMockEvent(linkEl);

    clickHandler!(event);

    expect(event.defaultPrevented).toBe(false);
    expect(event.propagationStopped).toBe(false);
    expect(h.navigated).toHaveLength(0);
  });

  it("rewrites multi-verse hover-link anchor to start verse for Obsidian page-preview", async () => {
    const h = pluginHarness();
    await h.plugin.onload();

    // Multi-verse range in wikilink format
    const event1 = { linktext: "Matthäus 5#1-3" };
    h.triggerWorkspaceEvent("hover-link", event1);
    expect(event1.linktext).toBe("Matthäus 5#1");

    // Multi-verse range with path
    const event2 = { linktext: "01 1. Mose/1. Mose 49.md#14-16" };
    h.triggerWorkspaceEvent("hover-link", event2);
    expect(event2.linktext).toBe("01 1. Mose/1. Mose 49.md#14");

    // Single verse anchor should stay unchanged
    const eventSingle = { linktext: "Matthäus 5#1" };
    h.triggerWorkspaceEvent("hover-link", eventSingle);
    expect(eventSingle.linktext).toBe("Matthäus 5#1");

    // Chapter only without anchor should stay unchanged
    const eventChapter = { linktext: "Matthäus 5" };
    h.triggerWorkspaceEvent("hover-link", eventChapter);
    expect(eventChapter.linktext).toBe("Matthäus 5");

    // Non-bible link should stay untouched
    const eventNonBible = { linktext: "Projekt-Plan#Abschnitt-2" };
    h.triggerWorkspaceEvent("hover-link", eventNonBible);
    expect(eventNonBible.linktext).toBe("Projekt-Plan#Abschnitt-2");
  });
});
