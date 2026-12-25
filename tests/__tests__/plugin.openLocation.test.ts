import { describe, it, expect } from "vitest";
import BibleStudyCompanionPlugin from "../../src/main";
import { BIBLE_VIEW_TYPE } from "../../src/views/BibleReaderView";

/**
 * „Bibel öffnen: Hauptfenster / Tab“ has to open a tab.
 *
 * The right-click menu on the ribbon icon offers all three locations. They were
 * passed to `openBible(location)` — and ignored there: the first already open
 * view won regardless of where it sat. Anyone with the Bible in the sidebar who
 * picked „Hauptfenster / Tab“ saw the sidebar flash and nothing else. A menu
 * entry that quietly declines is worse than one that is not there.
 *
 * The distinction the fix rests on: *whether* a place was named. Ribbon click,
 * command and scripture link name none — there whatever is open is meant.
 */

type Where = "left" | "right" | "tab";

function harness() {
  const leftSplit = { id: "left" };
  const rightSplit = { id: "right" };
  const rootSplit = { id: "root" };
  const roots: Record<Where, unknown> = { left: leftSplit, right: rightSplit, tab: rootSplit };

  /** Every view actually opened, in order, with where it landed. */
  const opened: Where[] = [];
  const revealed: Where[] = [];
  const leaves: { where: Where; view: unknown; getRoot: () => unknown }[] = [];

  const leafFor = (where: Where) => {
    const leaf = {
      where,
      view: null as unknown,
      getRoot: () => roots[where],
      setViewState: async (state: { type: string }) => {
        if (state.type !== BIBLE_VIEW_TYPE) return;
        leaf.view = { isBibleView: true };
        opened.push(where);
        leaves.push(leaf);
      },
    };
    return leaf;
  };

  const app: any = {
    vault: { on: () => ({}), getMarkdownFiles: () => [], getAbstractFileByPath: () => null },
    workspace: {
      leftSplit,
      rightSplit,
      rootSplit,
      on: () => ({}),
      onLayoutReady: (cb: () => void) => cb(),
      getLeavesOfType: (type: string) => (type === BIBLE_VIEW_TYPE ? leaves : []),
      revealLeaf: async (leaf: { where: Where }) => { revealed.push(leaf.where); },
      getRightLeaf: () => leafFor("right"),
      getLeftLeaf: () => leafFor("left"),
      getLeaf: () => leafFor("tab"),
      requestSaveLayout: () => {},
    },
    metadataCache: { getFileCache: () => null },
  };

  const plugin = new BibleStudyCompanionPlugin(app, {} as any);
  // The Obsidian stub's Plugin is bare; supply what onload() reaches for.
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
    registerDomEvent: () => {},
    register: () => {},
  });

  return { plugin, opened, revealed, leaves };
}

describe("openBible — the location that was asked for", () => {
  it("opens a tab when the Bible already sits in the right sidebar", async () => {
    const h = harness();
    await h.plugin.onload();

    await h.plugin.openBible("right");
    expect(h.opened, "first call lands in the right sidebar").toEqual(["right"]);

    await h.plugin.openBible("tab");
    expect(h.opened, "and the explicit tab choice really opens a tab").toEqual(["right", "tab"]);
  });

  it("reveals the existing view when it already sits in the place asked for", async () => {
    const h = harness();
    await h.plugin.onload();

    await h.plugin.openBible("right");
    await h.plugin.openBible("right");

    expect(h.opened, "no second view in the same place").toEqual(["right"]);
    expect(h.revealed).toEqual(["right", "right"]);
  });

  it("honours all three locations side by side", async () => {
    const h = harness();
    await h.plugin.onload();

    await h.plugin.openBible("right");
    await h.plugin.openBible("left");
    await h.plugin.openBible("tab");

    expect(h.opened).toEqual(["right", "left", "tab"]);
  });

  it("names no place without an argument and takes whatever is open", async () => {
    const h = harness();
    await h.plugin.onload();

    // The default from the settings is the right sidebar.
    await h.plugin.openBible();
    expect(h.opened).toEqual(["right"]);

    // Ribbon, command, scripture link: the open view is meant, not a new one.
    await h.plugin.openBible();
    await h.plugin.openBible();
    expect(h.opened, "still exactly one view").toEqual(["right"]);
    expect(h.revealed).toEqual(["right", "right", "right"]);
  });

  it("opens a new view rather than reusing a wrong one when the place is unknown", async () => {
    // Old Obsidian versions and the test stub have no `getRoot`. Then the place
    // cannot be determined — and guessing would reveal the wrong leaf.
    const h = harness();
    await h.plugin.onload();
    await h.plugin.openBible("right");
    for (const leaf of h.leaves) delete (leaf as { getRoot?: unknown }).getRoot;

    await h.plugin.openBible("right");

    expect(h.opened).toEqual(["right", "right"]);
  });
});
