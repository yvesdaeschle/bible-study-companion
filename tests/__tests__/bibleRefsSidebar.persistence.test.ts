import { describe, it, expect, vi } from "vitest";
import { TFile, MarkdownView } from "obsidian";
import { BibleRefsSidebarView } from "../../src/views/BibleRefsSidebarView";
import { RefsViewStateCache } from "../../src/core/refsViewStateCache";
import { asFake } from "./support/fakedom";
import { mergeSettings } from "../../src/core/settings";

interface FileSpec {
  path: string;
  content: string;
  delay?: number;
}

function createTestEnv(fileSpecs: FileSpec[]) {
  const fileMap = new Map(
    fileSpecs.map((d) => [
      d.path,
      Object.assign(new TFile(), {
        path: d.path,
        basename: d.path.split("/").pop()!.replace(/\.md$/, ""),
        extension: d.path.split(".").pop() || "md",
      }),
    ]),
  );
  const contentMap = new Map(fileSpecs.map((d) => [d.path, d.content]));
  const workspaceListeners: Record<string, ((...a: any[]) => void)[]> = {};
  const vaultListeners: Record<string, ((...a: any[]) => void)[]> = {};
  const metadataListeners: Record<string, ((...a: any[]) => void)[]> = {};

  let activeFile: TFile | null = null;
  let activeViewPath: string | null = null;
  const openLeafPaths = new Set<string>();

  const makeMarkdownLeaf = (path: string) => {
    const file = fileMap.get(path) ?? null;
    const view = Object.assign(Object.create(MarkdownView.prototype), {
      file,
      editor: { getValue: () => contentMap.get(path) ?? "" },
    });
    return { view };
  };

  const app: any = {
    vault: {
      cachedRead: (file: TFile) => Promise.resolve(contentMap.get(file.path) ?? ""),
      read: (file: TFile) => Promise.resolve(contentMap.get(file.path) ?? ""),
      getAbstractFileByPath: (p: string) => fileMap.get(p) ?? null,
      on: (name: string, fn: (...a: any[]) => void) => {
        (vaultListeners[name] ??= []).push(fn);
        return {};
      },
      off: (name: string, fn: (...a: any[]) => void) => {
        vaultListeners[name] = (vaultListeners[name] ?? []).filter((l) => l !== fn);
      },
    },
    metadataCache: {
      getFileCache: (file: TFile) => {
        const content = contentMap.get(file.path) ?? "";
        const lines = content.split("\n");
        const headings: any[] = [];
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          const m = line.match(/^(#{2,3})\s+(.*)$/);
          if (m) {
            headings.push({
              heading: m[2].trim(),
              level: m[1].length,
              position: { start: { line: i } },
            });
          }
        }
        return { headings };
      },
      on: (name: string, fn: (...a: any[]) => void) => {
        (metadataListeners[name] ??= []).push(fn);
        return {};
      },
      off: (name: string, fn: (...a: any[]) => void) => {
        metadataListeners[name] = (metadataListeners[name] ?? []).filter((l) => l !== fn);
      },
    },
    workspace: {
      getActiveFile: () => activeFile,
      getActiveViewOfType: (type: unknown) =>
        type === MarkdownView && activeViewPath ? makeMarkdownLeaf(activeViewPath).view : null,
      getLeavesOfType: (type: string) =>
        type === "markdown" ? Array.from(openLeafPaths).map((p) => makeMarkdownLeaf(p)) : [],
      onLayoutReady: (cb: () => void) => cb(),
      on: (name: string, fn: (...a: any[]) => void) => {
        (workspaceListeners[name] ??= []).push(fn);
        return {};
      },
      off: (name: string, fn: (...a: any[]) => void) => {
        workspaceListeners[name] = (workspaceListeners[name] ?? []).filter((l) => l !== fn);
      },
    },
  };

  const leaf: any = { app };

  return {
    app,
    leaf,
    fileMap,
    setActiveFile: (path: string | null) => {
      activeFile = path ? fileMap.get(path) ?? null : null;
    },
    setContent: (path: string, content: string) => {
      contentMap.set(path, content);
    },
    fireWorkspace: (name: string, ...args: unknown[]) => {
      for (const fn of workspaceListeners[name] ?? []) fn(...args);
    },
  };
}

describe("BibleRefsSidebarView — Navigation Resilience & State Persistence", () => {
  it("persists and restores expanded lanes, references, and scroll position across note navigation", async () => {
    const env = createTestEnv([
      {
        path: "Notes/NoteA.md",
        content: `## Abschnitt Eins\n1. Mose 1:1\n\n## Abschnitt Zwei\n1. Mose 2:1`,
      },
      {
        path: "Notes/NoteB.md",
        content: `## Anderer Abschnitt\nJohannes 3:16`,
      },
    ]);

    const sharedCache = new RefsViewStateCache(50);
    const view = new BibleRefsSidebarView(env.leaf, { refsStateCache: sharedCache });
    await view.onOpen();

    // 1. Open NoteA
    env.setActiveFile("Notes/NoteA.md");
    await view.rescan();

    const root = asFake(view.contentEl);
    const laneHeaders = root.querySelectorAll(".bsc-lane-header");
    expect(laneHeaders).toHaveLength(2);

    // Lanes start open; fold the second one away (Abschnitt Zwei)
    await laneHeaders[1].click();
    const laneRows = root.querySelectorAll(".bsc-lane-row");
    expect(laneRows[1].classList.contains("is-collapsed")).toBe(true);

    // Expand the reference row in the first lane (1. Mose 1:1)
    const refItems = root.querySelectorAll(".bsc-refs-item");
    await refItems[0].click();
    const refRows = root.querySelectorAll(".bsc-refs-row");
    expect(refRows[0].classList.contains("is-expanded")).toBe(true);

    // Simulate user scroll in NoteA
    root.scrollTop = 120;
    root.fire("scroll");

    // Verify cache has stored NoteA's state
    const cachedA = sharedCache.get("Notes/NoteA.md");
    expect(cachedA).toBeDefined();
    expect(cachedA?.collapsedLanes).toEqual(["Abschnitt Zwei"]);
    expect(cachedA?.expandedRefs["Abschnitt Eins"]).toContain("1:1:1:1");
    expect(cachedA?.scrollTop).toBe(120);

    // 2. Navigate away to NoteB
    env.setActiveFile("Notes/NoteB.md");
    await view.rescan();

    // NoteB renders its own content: its lane open, its passage closed
    const noteBHeadings = root.querySelectorAll(".bsc-lane-title");
    expect(noteBHeadings[0].text).toBe("Anderer Abschnitt");
    const noteBLanes = root.querySelectorAll(".bsc-lane-row");
    expect(noteBLanes[0].classList.contains("is-collapsed")).toBe(false);
    expect(root.querySelectorAll(".bsc-refs-row")[0].classList.contains("is-expanded")).toBe(false);
    expect(root.scrollTop).toBe(0);

    // 3. Navigate back to NoteA!
    env.setActiveFile("Notes/NoteA.md");
    await view.rescan();

    // NoteA's state must be completely and seamlessly rehydrated!
    const rehydratedLaneRows = root.querySelectorAll(".bsc-lane-row");
    expect(rehydratedLaneRows[0].classList.contains("is-collapsed")).toBe(false); // Lane 1 stayed open!
    expect(rehydratedLaneRows[1].classList.contains("is-collapsed")).toBe(true);  // Lane 2 stayed closed!

    const rehydratedRefRows = root.querySelectorAll(".bsc-refs-row");
    expect(rehydratedRefRows[0].classList.contains("is-expanded")).toBe(true); // 1. Mose 1:1 stayed open!
    expect(rehydratedRefRows[1].classList.contains("is-expanded")).toBe(false);

    // Scroll position is restored
    expect(root.scrollTop).toBe(120);
  });

  it("puts the study pane back under the passage and verse it was on", async () => {
    const env = createTestEnv([
      { path: "Notes/NoteA.md", content: `1. Mose 1:1-2` },
      { path: "Notes/NoteB.md", content: `Matthäus 1:1` },
    ]);
    const bibleFile = Object.assign(new TFile(), { path: "_System/Bibel/01 1. Mose/1. Mose 1.md", basename: "1. Mose 1", extension: "md" });
    env.fileMap.set(bibleFile.path, bibleFile);
    env.setContent(bibleFile.path, "###### 1\nEins.\n\n###### 2\nZwei.");

    const sharedCache = new RefsViewStateCache(50);
    const indexer: any = { hasCompletedInitialBuild: true, notesFor: () => [], chapterMentionsFor: () => [], mentionsFor: () => [], onUpdate: () => () => {} };
    const media: any = { forVerse: () => [], resolve: () => null };
    const view = new BibleRefsSidebarView(env.leaf, {
      settings: () => mergeSettings(undefined),
      indexer,
      media,
      refsStateCache: sharedCache,
    });
    await view.onOpen();
    env.setActiveFile("Notes/NoteA.md");
    await view.rescan();

    const root = asFake(view.contentEl);
    await root.querySelectorAll(".bsc-refs-item")[0].click();
    root.querySelectorAll(".bsc-verse").find((v) => v.dataset.verse === "2")!.fire("click");
    await new Promise((r) => setTimeout(r, 0));
    expect(sharedCache.get("Notes/NoteA.md")?.focused).toEqual({ lane: "__no_section__", ref: "1:1:1:2", verse: 2, chapter: 1 });

    env.setActiveFile("Notes/NoteB.md");
    await view.rescan();
    expect(view.getStudyPane()).toBeNull();

    env.setActiveFile("Notes/NoteA.md");
    await view.rescan();
    expect(view.getStudyPane()?.currentVerse()?.verse).toBe(2);
    expect(root.querySelectorAll(".bsc-refs-row")[0].querySelectorAll(".bsc-study")).toHaveLength(1);
  });

  it("gracefully falls back and prunes state when verses or headings are deleted while away", async () => {
    const env = createTestEnv([
      {
        path: "Notes/NoteA.md",
        content: `## Altes Thema\n1. Mose 1:1\n1. Mose 1:2`,
      },
    ]);

    const sharedCache = new RefsViewStateCache(50);
    const view = new BibleRefsSidebarView(env.leaf, { refsStateCache: sharedCache });
    await view.onOpen();

    env.setActiveFile("Notes/NoteA.md");
    await view.rescan();

    const root = asFake(view.contentEl);
    // Expand 1. Mose 1:1
    await root.querySelectorAll(".bsc-refs-item")[0].click();

    // Verify cache has 1. Mose 1:1 under Altes Thema
    expect(sharedCache.get("Notes/NoteA.md")?.expandedRefs["Altes Thema"]).toContain("1:1:1:1");

    // While away, NoteA is modified: "Altes Thema" is renamed to "Neues Thema", and 1. Mose 1:1 is deleted!
    env.setContent("Notes/NoteA.md", `## Neues Thema\n1. Mose 1:2`);

    // Switch to another file and then back to NoteA
    const noteB = Object.assign(new TFile(), {
      path: "Notes/NoteB.md",
      basename: "NoteB",
      extension: "md",
    });
    env.fileMap.set("Notes/NoteB.md", noteB);
    env.setContent("Notes/NoteB.md", "Psalm 23:1");

    env.setActiveFile("Notes/NoteB.md");
    await view.rescan();

    env.setActiveFile("Notes/NoteA.md");
    // Should rehydrate without errors, gracefully pruning deleted "Altes Thema" and "1:1:1:1"
    await view.rescan();

    const currentLanes = view.getCurrentLanes();
    expect(currentLanes[0].heading).toBe("Neues Thema");

    // The stale lane and verse should not be in the view's expanded sets
    expect(view.isRefExpanded("Altes Thema", "1:1:1:1")).toBe(false);
  });

  it("persists view state across view leaf lifecycle changes (onClose and reopening with shared cache)", async () => {
    const env = createTestEnv([
      {
        path: "Notes/NoteA.md",
        content: `## Abschnitt 1\n1. Mose 1:1`,
      },
    ]);

    const sharedCache = new RefsViewStateCache(50);
    const view1 = new BibleRefsSidebarView(env.leaf, { refsStateCache: sharedCache });
    await view1.onOpen();

    env.setActiveFile("Notes/NoteA.md");
    await view1.rescan();

    const root1 = asFake(view1.contentEl);
    await root1.querySelectorAll(".bsc-refs-item")[0].click();
    root1.scrollTop = 75;

    // View is closed / unmounted
    await view1.onClose();

    // Now a new view instance is mounted (e.g. user reopened the sidebar tab)
    const view2 = new BibleRefsSidebarView(env.leaf, { refsStateCache: sharedCache });
    await view2.onOpen();

    env.setActiveFile("Notes/NoteA.md");
    await view2.rescan();

    const root2 = asFake(view2.contentEl);
    const laneRow = root2.querySelectorAll(".bsc-lane-row")[0];
    const refRow = root2.querySelectorAll(".bsc-refs-row")[0];

    // State is preserved across the lifecycle!
    expect(laneRow.classList.contains("is-collapsed")).toBe(false);
    expect(refRow.classList.contains("is-expanded")).toBe(true);
    expect(root2.scrollTop).toBe(75);
  });

  it("supports getState and setState for Obsidian leaf persistence", async () => {
    const env = createTestEnv([
      {
        path: "Notes/NoteA.md",
        content: `1. Mose 1:1`,
      },
    ]);

    const view = new BibleRefsSidebarView(env.leaf);
    await view.onOpen();

    env.setActiveFile("Notes/NoteA.md");
    await view.rescan();

    const state = view.getState();
    expect(state).toEqual({ currentFilePath: "Notes/NoteA.md" });

    // setState re-rescans the file — the remembered one while no note is active
    env.setActiveFile(null);
    const rescanSpy = vi.spyOn(view, "rescan");
    await view.setState({ currentFilePath: "Notes/NoteA.md" }, { history: false });
    expect(rescanSpy).toHaveBeenCalledWith(true, env.fileMap.get("Notes/NoteA.md"));
  });

  it("draws the active note, not the remembered one, when the panel is loaded late (M3)", async () => {
    const env = createTestEnv([
      { path: "Notes/NoteA.md", content: `1. Mose 1:1` },
      { path: "Notes/NoteB.md", content: `Johannes 3:16` },
    ]);
    const view = new BibleRefsSidebarView(env.leaf);
    await view.onOpen();
    env.setActiveFile("Notes/NoteB.md");

    const rescanSpy = vi.spyOn(view, "rescan");
    await view.setState({ currentFilePath: "Notes/NoteA.md" }, { history: false });
    expect(rescanSpy).toHaveBeenCalledWith(true, env.fileMap.get("Notes/NoteB.md"));
    expect(rescanSpy).not.toHaveBeenCalledWith(true, env.fileMap.get("Notes/NoteA.md"));
  });

  describe("overtaken scans and hidden panels", () => {
    const notes = [
      { path: "Notes/NoteA.md", content: `## Abschnitt Eins\n1. Mose 1:1` },
      { path: "Notes/NoteB.md", content: `## Anderer Abschnitt\nJohannes 3:16` },
      { path: "Notes/NoteC.md", content: `## Dritter Abschnitt\nPsalm 23:1` },
    ];

    /** Makes reads of one note wait until `release()` is called. */
    function holdReadsOf(env: ReturnType<typeof createTestEnv>, path: string) {
      const original = env.app.vault.cachedRead;
      let release!: () => void;
      const gate = new Promise<void>((r) => { release = r; });
      env.app.vault.cachedRead = async (file: TFile) => {
        if (file.path === path) await gate;
        return original(file);
      };
      return release;
    }

    async function openAExpanded(env: ReturnType<typeof createTestEnv>, cache: RefsViewStateCache) {
      const view = new BibleRefsSidebarView(env.leaf, { refsStateCache: cache });
      await view.onOpen();
      env.setActiveFile("Notes/NoteA.md");
      await view.rescan();
      const root = asFake(view.contentEl);
      await root.querySelectorAll(".bsc-refs-item")[0].click();
      root.scrollTop = 120;
      root.fire("scroll");
      return { view, root };
    }

    it("keeps note A's state when a scan for B is overtaken by a scan for C", async () => {
      const env = createTestEnv(notes);
      const cache = new RefsViewStateCache(50);
      const { view, root } = await openAExpanded(env, cache);

      const release = holdReadsOf(env, "Notes/NoteB.md");
      env.setActiveFile("Notes/NoteB.md");
      const scanB = view.rescan(true);
      env.setActiveFile("Notes/NoteC.md");
      const scanC = view.rescan(true);
      release();
      await Promise.all([scanB, scanC]);

      const cachedA = cache.get("Notes/NoteA.md");
      expect(cachedA?.collapsedLanes).toEqual([]);
      expect(cachedA?.expandedRefs["Abschnitt Eins"]).toContain("1:1:1:1");
      expect(cachedA?.scrollTop).toBe(120);

      env.setActiveFile("Notes/NoteA.md");
      await view.rescan();
      expect(root.querySelectorAll(".bsc-refs-row")[0].classList.contains("is-expanded")).toBe(true);
      expect(root.scrollTop).toBe(120);
    });

    it("does not write note B's state over A when A→B→A is overtaken", async () => {
      const env = createTestEnv(notes);
      const cache = new RefsViewStateCache(50);
      const { view, root } = await openAExpanded(env, cache);

      const release = holdReadsOf(env, "Notes/NoteB.md");
      env.setActiveFile("Notes/NoteB.md");
      const scanB = view.rescan(true);
      env.setActiveFile("Notes/NoteA.md");
      const scanA = view.rescan(true);
      release();
      await Promise.all([scanB, scanA]);

      // The screen still shows A with its row open; a later scroll must save A's state.
      expect(root.querySelectorAll(".bsc-refs-row")[0].classList.contains("is-expanded")).toBe(true);
      root.scrollTop = 130;
      root.fire("scroll");

      const cachedA = cache.get("Notes/NoteA.md");
      expect(cachedA?.expandedRefs["Abschnitt Eins"]).toContain("1:1:1:1");
      expect(cachedA?.scrollTop).toBe(130);
    });

    it("keeps the scroll position when the note changes while the panel is hidden", async () => {
      const env = createTestEnv(notes);
      const cache = new RefsViewStateCache(50);
      const { view, root } = await openAExpanded(env, cache);
      let shown = true;
      (root as any).isShown = () => shown;

      // Collapsed sidebar / closed mobile drawer: the browser reports 0.
      shown = false;
      root.scrollTop = 0;
      env.setActiveFile("Notes/NoteB.md");
      await view.rescan();
      expect(cache.get("Notes/NoteA.md")?.scrollTop).toBe(120);

      env.setActiveFile("Notes/NoteA.md");
      await view.rescan();
      shown = true;
      expect(cache.get("Notes/NoteA.md")?.scrollTop).toBe(120);
    });

    it("puts the scroll position back when a hidden panel is shown again", async () => {
      let observed: (() => void) | undefined;
      vi.stubGlobal("ResizeObserver", class {
        constructor(cb: () => void) { observed = cb; }
        observe() {}
        disconnect() {}
      });
      try {
        const env = createTestEnv(notes);
        const { root } = await openAExpanded(env, new RefsViewStateCache(50));
        let shown = true;
        (root as any).isShown = () => shown;

        shown = false;
        root.scrollTop = 0; // reset by the browser when the panel is hidden
        shown = true;
        observed?.();

        expect(root.scrollTop).toBe(120);
      } finally {
        vi.unstubAllGlobals();
      }
    });
  });
});
