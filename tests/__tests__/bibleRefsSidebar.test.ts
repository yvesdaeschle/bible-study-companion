import { describe, it, expect, vi } from "vitest";
import { TFile, MarkdownView } from "obsidian";
import { BibleRefsSidebarView } from "../../src/views/BibleRefsSidebarView";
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
    setActiveView: (path: string | null) => {
      activeViewPath = path;
    },
    setOpenLeaves: (paths: string[]) => {
      openLeafPaths.clear();
      for (const p of paths) openLeafPaths.add(p);
    },
    fire: (name: string, ...args: unknown[]) => {
      for (const fn of workspaceListeners[name] ?? []) fn(...args);
    },
    fireVault: (name: string, ...args: unknown[]) => {
      for (const fn of vaultListeners[name] ?? []) fn(...args);
    },
    fireMetadata: (name: string, ...args: unknown[]) => {
      for (const fn of metadataListeners[name] ?? []) fn(...args);
    },
  };
}

describe("BibleRefsSidebarView — User Story 1 Rendering", () => {
  it("renders references with formatRef label and occurrence badge when count > 1", async () => {
    const env = createTestEnv([
      {
        path: "Notes/study.md",
        content: `# Predigtnotizen
Erster Gedanke aus [[1. Mose 49#14]].
Später nochmal 1. Mose 49:14 erwähnt.
Schliesslich auch noch Jesaja 40:8 zitieren.`,
      },
    ]);

    const view = new BibleRefsSidebarView(env.leaf);
    await view.onOpen();

    env.setActiveFile("Notes/study.md");
    await view.rescan();

    const refs = view.getCurrentReferences();
    expect(refs).toHaveLength(2);
    expect(refs[0].startVerse).toBe(14);
    expect(refs[0].occurrenceCount).toBe(2);
    expect(refs[1].startVerse).toBe(8);
    expect(refs[1].occurrenceCount).toBe(1);

    const labels = asFake(view.contentEl).querySelectorAll(".bsc-refs-label").map((el: any) => el.text);
    expect(labels).toContain("1. Mose 49:14");
    expect(labels).toContain("Jesaja 40:8");

    const badges = asFake(view.contentEl).querySelectorAll(".bsc-refs-count").map((el: any) => el.text);
    // Only the verse with occurrenceCount > 1 gets a badge
    expect(badges).toHaveLength(1);
    expect(badges[0]).toBe("(×2)");
  });

  it("shows linked and unlinked references identically with no distinction", async () => {
    const env = createTestEnv([
      {
        path: "Notes/compare.md",
        content: `Link: [[1. Mose 1#1]]\nFließtext: 1. Mose 1:2`,
      },
    ]);

    const view = new BibleRefsSidebarView(env.leaf);
    await view.onOpen();

    env.setActiveFile("Notes/compare.md");
    await view.rescan();

    const rows = asFake(view.contentEl).querySelectorAll(".bsc-refs-item");
    expect(rows).toHaveLength(2);
    // Both items have identical class names and structure — no badge or icon distinguishing form
    expect(rows[0].cls).toBe(rows[1].cls);
  });

  it("renders clear empty state when note has no references", async () => {
    const env = createTestEnv([
      {
        path: "Notes/empty.md",
        content: `Ein ganz gewöhnlicher Text ohne Bibelstellen.`,
      },
    ]);

    const view = new BibleRefsSidebarView(env.leaf);
    await view.onOpen();

    env.setActiveFile("Notes/empty.md");
    await view.rescan();

    expect(view.getCurrentReferences()).toHaveLength(0);
    const emptyState = asFake(view.contentEl).querySelectorAll(".bsc-refs-empty-state");
    expect(emptyState).toHaveLength(1);
    expect(emptyState[0].text).toContain("Keine Bibelstellen in dieser Notiz gefunden");
  });

  it("renders inactive state when active file is null or not markdown", async () => {
    const env = createTestEnv([
      {
        path: "Images/photo.png",
        content: "",
      },
    ]);

    const view = new BibleRefsSidebarView(env.leaf);
    await view.onOpen();

    // No file active
    env.setActiveFile(null);
    await view.rescan();
    expect(view.getCurrentFile()).toBeNull();
    let emptyState = asFake(view.contentEl).querySelectorAll(".bsc-refs-empty-state");
    expect(emptyState[0].text).toContain("Öffne eine Notiz");

    // Non-markdown file active
    env.setActiveFile("Images/photo.png");
    await view.rescan();
    expect(view.getCurrentFile()).toBeNull();
    emptyState = asFake(view.contentEl).querySelectorAll(".bsc-refs-empty-state");
    expect(emptyState[0].text).toContain("Öffne eine Notiz");
  });

  it("renders all references without truncation or pagination", async () => {
    // Generate a note with 60 truly distinct Bible references
    const gen = Array.from({ length: 30 }, (_, i) => `1. Mose 1:${i + 1}`);
    const ex = Array.from({ length: 30 }, (_, i) => `2. Mose 1:${i + 1}`);
    const lines = [...gen, ...ex];
    const env = createTestEnv([
      {
        path: "Notes/many.md",
        content: lines.join("\n"),
      },
    ]);

    const view = new BibleRefsSidebarView(env.leaf);
    await view.onOpen();

    env.setActiveFile("Notes/many.md");
    await view.rescan();

    const refs = view.getCurrentReferences();
    expect(refs.length).toBe(60);

    const renderedItems = asFake(view.contentEl).querySelectorAll(".bsc-refs-item");
    // All 60 must be rendered without truncation or pagination
    expect(renderedItems.length).toBe(60);
  });
});

describe("BibleRefsSidebarView — User Story 2 & 3 Expand and Study Material", () => {
  it("opens a passage to its text and, below it, the study pane with mentions and media", async () => {
    const env = createTestEnv([
      { path: "Notes/study.md", content: `Ref: 1. Mose 49:14` },
      { path: "Notes/mentionDoc.md", content: `In Zeile 5 steht 1. Mose 49:14 erwähnt.` },
      { path: "_System/Bibel/01 1. Mose/1. Mose 49.md", content: "###### 14\nIssachar ist ein knochiger Esel." },
    ]);

    const mockIndexer: any = {
      hasCompletedInitialBuild: true,
      mentionsFor: (book: any, chapter: number, verse: number) =>
        book.number === 1 && chapter === 49 && verse === 14
          ? [
              {
                file: env.fileMap.get("Notes/mentionDoc.md"),
                sourcePath: "Notes/mentionDoc.md",
                mention: { line: 5, offset: 10, matchText: "1. Mose 49:14" },
                snippet: { text: "In Zeile 5 steht 1. Mose 49:14 erwähnt.", matchStart: 18, matchEnd: 32, truncatedBefore: false, truncatedAfter: false },
              },
            ]
          : [],
      onUpdate: () => () => {},
    };
    const mockMedia: any = {
      forVerse: (book: any, chapter: number, verse: number) =>
        book.number === 1 && chapter === 49 && verse === 14 ? [{ file: "Files/map.png", kind: "image", resolved: null }] : [],
      resolve: () => null,
    };

    const view = new BibleRefsSidebarView(env.leaf, { indexer: mockIndexer, media: mockMedia, settings: () => mergeSettings(undefined) });
    await view.onOpen();
    env.setActiveFile("Notes/study.md");
    await view.rescan();

    const items = asFake(view.contentEl).querySelectorAll(".bsc-refs-item");
    expect(items).toHaveLength(1);
    const details = asFake(view.contentEl).querySelectorAll(".bsc-refs-details");
    expect(details[0].parent!.hasClass("is-expanded")).toBe(false);

    await items[0].click();
    expect(details[0].parent!.hasClass("is-expanded")).toBe(true);
    expect(details[0].querySelectorAll(".bsc-refs-scripture")).toHaveLength(1);
    expect(asFake(view.contentEl).querySelectorAll(".bsc-refs-material-toggle")).toHaveLength(0);
    expect(details[0].querySelectorAll(".bsc-study")).toHaveLength(1);

    expect(details[0].textContent).toContain("Erwähnungen im Vault");
    expect(details[0].textContent).toContain("mentionDoc");
    expect(details[0].textContent).toContain("Medien zum Vers");
    expect(details[0].textContent).toContain("map.png");
  });

  it("shows empty study hint with attach button when a verse has neither mentions nor media", async () => {
    const env = createTestEnv([{ path: "Notes/study.md", content: `Ref: 1. Mose 49:14` }]);
    const mockIndexer: any = { hasCompletedInitialBuild: true, mentionsFor: () => [], onUpdate: () => () => {} };
    const mockMedia: any = { forVerse: () => [], resolve: () => null };

    const view = new BibleRefsSidebarView(env.leaf, { indexer: mockIndexer, media: mockMedia, settings: () => mergeSettings(undefined) });
    await view.onOpen();
    env.setActiveFile("Notes/study.md");
    await view.rescan();
    await asFake(view.contentEl).querySelectorAll(".bsc-refs-item")[0].click();

    const details = asFake(view.contentEl).querySelectorAll(".bsc-refs-details")[0];
    expect(details.textContent).not.toContain("Erwähnungen im Vault");
    expect(details.textContent).toContain("Keine Erwähnungen oder Medien.");
    expect(details.textContent).toContain("Datei");
  });

  it("shows no count while the index is still being built", async () => {
    const env = createTestEnv([{ path: "Notes/study.md", content: `Ref: 1. Mose 49:14` }]);
    const mockIndexer: any = { hasCompletedInitialBuild: false, notesFor: () => [], chapterMentionsFor: () => [], mentionsFor: () => [], onUpdate: () => () => {} };

    const view = new BibleRefsSidebarView(env.leaf, { indexer: mockIndexer });
    await view.onOpen();
    env.setActiveFile("Notes/study.md");
    await view.rescan();
    await new Promise((r) => setTimeout(r, 0));

    const badge = asFake(view.contentEl).querySelectorAll(".bsc-refs-notes-badge")[0];
    expect(badge.text ?? "").toBe("");
  });

  it("allows multiple rows to be expanded concurrently", async () => {
    const env = createTestEnv([
      {
        path: "Notes/study.md",
        content: `1. Mose 49:14\n1. Mose 49:15`,
      },
    ]);

    const mockIndexer: any = {
      hasCompletedInitialBuild: true,
      notesFor: () => [],
      chapterMentionsFor: () => [], mentionsFor: () => [],
      onUpdate: () => () => {},
    };

    const view = new BibleRefsSidebarView(env.leaf, { indexer: mockIndexer });
    await view.onOpen();

    env.setActiveFile("Notes/study.md");
    await view.rescan();

    const items = asFake(view.contentEl).querySelectorAll(".bsc-refs-item");
    expect(items).toHaveLength(2);

    const details = asFake(view.contentEl).querySelectorAll(".bsc-refs-details");
    expect(details).toHaveLength(2);

    // Expand first row
    await items[0].click();
    expect(details[0].parent!.hasClass("is-expanded")).toBe(true);
    expect(details[1].parent!.hasClass("is-expanded")).toBe(false);

    // Expand second row — first row must stay expanded!
    await items[1].click();
    expect(details[0].parent!.hasClass("is-expanded")).toBe(true);
    expect(details[1].parent!.hasClass("is-expanded")).toBe(true);
  });

  it("keeps one study pane, under the passage opened last", async () => {
    const env = createTestEnv([{ path: "Notes/study.md", content: `1. Mose 49:14\n1. Mose 49:15` }]);
    const mockIndexer: any = { hasCompletedInitialBuild: true, notesFor: () => [], chapterMentionsFor: () => [], mentionsFor: () => [], onUpdate: () => () => {} };
    const mockMedia: any = { forVerse: () => [], resolve: () => null };
    const view = new BibleRefsSidebarView(env.leaf, { indexer: mockIndexer, media: mockMedia, settings: () => mergeSettings(undefined) });
    await view.onOpen();
    env.setActiveFile("Notes/study.md");
    await view.rescan();

    const items = asFake(view.contentEl).querySelectorAll(".bsc-refs-item");
    const details = asFake(view.contentEl).querySelectorAll(".bsc-refs-details");
    await items[0].click();
    expect(details[0].querySelectorAll(".bsc-study")).toHaveLength(1);
    await items[1].click();
    expect(details[0].querySelectorAll(".bsc-study")).toHaveLength(0);
    expect(details[1].querySelectorAll(".bsc-study")).toHaveLength(1);
    expect(view.getStudyPane()?.currentVerse()?.verse).toBe(15);
  });

  it("resets expand state when active file changes", async () => {
    const env = createTestEnv([
      {
        path: "Notes/noteA.md",
        content: `1. Mose 49:14`,
      },
      {
        path: "Notes/noteB.md",
        content: `1. Mose 49:14`,
      },
    ]);

    const mockIndexer: any = {
      hasCompletedInitialBuild: true,
      notesFor: () => [],
      chapterMentionsFor: () => [], mentionsFor: () => [],
      onUpdate: () => () => {},
    };

    const view = new BibleRefsSidebarView(env.leaf, { indexer: mockIndexer });
    await view.onOpen();

    env.setActiveFile("Notes/noteA.md");
    await view.rescan();

    let items = asFake(view.contentEl).querySelectorAll(".bsc-refs-item");
    let details = asFake(view.contentEl).querySelectorAll(".bsc-refs-details");
    await items[0].click();
    expect(details[0].parent!.hasClass("is-expanded")).toBe(true);

    // Switch active file to noteB
    env.setActiveFile("Notes/noteB.md");
    await view.rescan();

    items = asFake(view.contentEl).querySelectorAll(".bsc-refs-item");
    details = asFake(view.contentEl).querySelectorAll(".bsc-refs-details");
    // After note switch, the row must start collapsed
    expect(details[0].parent!.hasClass("is-expanded")).toBe(false);
  });

  it("counts the mentions of every verse in a range", async () => {
    const env = createTestEnv([
      { path: "Notes/study.md", content: `1. Mose 49:14-16` },
      { path: "Notes/note14.md", content: `Mention for verse 14` },
      { path: "Notes/note15.md", content: `Mention for verse 15` },
    ]);
    const queriedVerses: number[] = [];
    const mockIndexer: any = {
      hasCompletedInitialBuild: true,
      mentionsFor: (_book: any, _chapter: number, verse: number) => {
        queriedVerses.push(verse);
        if (verse === 14) return [{ file: env.fileMap.get("Notes/note14.md"), sourcePath: "Notes/note14.md", mention: { offset: 0 } }];
        if (verse === 15) return [{ file: env.fileMap.get("Notes/note15.md"), sourcePath: "Notes/note15.md", mention: { offset: 0 } }];
        return [];
      },
      onUpdate: () => () => {},
    };

    const view = new BibleRefsSidebarView(env.leaf, { indexer: mockIndexer });
    await view.onOpen();
    env.setActiveFile("Notes/study.md");
    await view.rescan();
    await new Promise((r) => setTimeout(r, 0));

    expect(queriedVerses).toEqual(expect.arrayContaining([14, 15, 16]));
    const badge = asFake(view.contentEl).querySelectorAll(".bsc-refs-notes-badge")[0];
    expect(badge.text).toBe("2");
    expect(badge.getAttribute("aria-label")).toBe("2 Erwähnungen");
    expect(badge.getAttribute("role")).toBe("img");
    const item = asFake(view.contentEl).querySelectorAll(".bsc-refs-item")[0];
    expect(item.getAttribute("aria-label")).toBeNull();
    expect(item.getAttribute("aria-expanded")).not.toBeNull();
  });

  it("formats multi-verse ranges correctly in the UI", async () => {
    const env = createTestEnv([
      {
        path: "Notes/study.md",
        content: `Hier ist 1. Mose 49:14-16 im Text.`,
      },
    ]);

    const view = new BibleRefsSidebarView(env.leaf);
    await view.onOpen();

    env.setActiveFile("Notes/study.md");
    await view.rescan();

    const label = asFake(view.contentEl).querySelectorAll("span.bsc-refs-label")[0];
    expect(label.text).toBe("1. Mose 49:14-16");
  });

  it("filters out the active note itself from mentions", async () => {
    const env = createTestEnv([
      { path: "Notes/Predigtdienst.md", content: `Matthäus 24:14` },
      { path: "Notes/Other.md", content: `Eine andere Notiz` },
    ]);
    const mockIndexer: any = {
      hasCompletedInitialBuild: true,
      mentionsFor: () => [
        {
          file: env.fileMap.get("Notes/Predigtdienst.md"),
          sourcePath: "Notes/Predigtdienst.md",
          mention: { line: 1, offset: 0, matchText: "Matthäus 24:14" },
          snippet: { text: "Matthäus 24:14", matchStart: 0, matchEnd: 14, truncatedBefore: false, truncatedAfter: false },
        },
        {
          file: env.fileMap.get("Notes/Other.md"),
          sourcePath: "Notes/Other.md",
          mention: { line: 1, offset: 0, matchText: "Matthäus 24:14" },
          snippet: { text: "Eine andere Notiz", matchStart: 0, matchEnd: 17, truncatedBefore: false, truncatedAfter: false },
        },
      ],
      onUpdate: () => () => {},
    };
    const mockMedia: any = { forVerse: () => [], resolve: () => null };

    const view = new BibleRefsSidebarView(env.leaf, { indexer: mockIndexer, media: mockMedia, settings: () => mergeSettings(undefined) });
    await view.onOpen();
    env.setActiveFile("Notes/Predigtdienst.md");
    await view.rescan();
    await asFake(view.contentEl).querySelectorAll(".bsc-refs-item")[0].click();

    const details = asFake(view.contentEl).querySelectorAll(".bsc-refs-details")[0];
    expect(details.textContent).toContain("Eine andere Notiz");
    expect(details.textContent).not.toContain("Predigtdienst");
  });

  it("deletes media of a later verse in a range from that verse, chosen in the passage", async () => {
    const env = createTestEnv([
      { path: "Notes/study.md", content: `1. Mose 49:14-16` },
      { path: "_System/Bibel/01 1. Mose/1. Mose 49.md", content: "###### 14\nVierzehn.\n\n###### 15\nFuenfzehn.\n\n###### 16\nSechzehn." },
    ]);
    const removedCalls: { verse: number; file: string }[] = [];
    const mockMedia: any = {
      forVerse: (_book: any, _chapter: number, verse: number) =>
        verse === 15 ? [{ file: "Files/map.png", kind: "image", resolved: null }] : [],
      resolve: () => null,
      versesOf: () => [],
      remove: (_book: any, _chapter: number, verse: number, file: string) => {
        removedCalls.push({ verse, file });
        return Promise.resolve(true);
      },
    };
    const mockIndexer: any = { hasCompletedInitialBuild: true, notesFor: () => [], chapterMentionsFor: () => [], mentionsFor: () => [], onUpdate: () => () => {} };

    const view = new BibleRefsSidebarView(env.leaf, { indexer: mockIndexer, media: mockMedia, settings: () => mergeSettings(undefined) });
    await view.onOpen();
    env.setActiveFile("Notes/study.md");
    await view.rescan();
    await asFake(view.contentEl).querySelectorAll(".bsc-refs-item")[0].click();

    // The pane starts on verse 14; a click on verse 15 in the passage moves it there.
    const verse15 = asFake(view.contentEl).querySelectorAll(".bsc-verse").find((v) => v.dataset.verse === "15")!;
    verse15.fire("click");
    await new Promise((r) => setTimeout(r, 0));
    expect(view.getStudyPane()?.currentVerse()?.verse).toBe(15);

    const details = asFake(view.contentEl).querySelectorAll(".bsc-refs-details")[0];
    const delBtns = details.querySelectorAll("button.bsc-card-danger");
    expect(delBtns.length).toBe(1);
    await delBtns[0].click();
    const openModals = (globalThis as any).__openModals;
    const modal = openModals[openModals.length - 1];
    await modal.contentEl.querySelectorAll("button.bsc-media-delete-btn")[0].click();

    expect(removedCalls).toEqual([{ verse: 15, file: "Files/map.png" }]);
  });

  it("keeps scroll and rows when the index changes", async () => {
    const env = createTestEnv([{ path: "Notes/study.md", content: `1. Mose 49:14\nJesaja 40:8` }]);
    const mockIndexer: any = { hasCompletedInitialBuild: true, notesFor: () => [], chapterMentionsFor: () => [], mentionsFor: () => [], onUpdate: () => () => {} };
    const view = new BibleRefsSidebarView(env.leaf, { indexer: mockIndexer });
    await view.onOpen();
    env.setActiveFile("Notes/study.md");
    await view.rescan();

    const rowsBefore = asFake(view.contentEl).querySelectorAll(".bsc-refs-row");
    await asFake(view.contentEl).querySelectorAll(".bsc-refs-item")[0].click();
    (asFake(view.contentEl) as any).scrollTop = 150;
    await view.refreshExpanded();

    expect((asFake(view.contentEl) as any).scrollTop).toBe(150);
    const rowsAfter = asFake(view.contentEl).querySelectorAll(".bsc-refs-row");
    expect(rowsAfter[0]).toBe(rowsBefore[0]);
    expect(rowsAfter[1]).toBe(rowsBefore[1]);
  });

  it("registers workspace events via registerEvent on onOpen", async () => {
    const env = createTestEnv([]);
    const view = new BibleRefsSidebarView(env.leaf);
    const registerSpy = vi.spyOn(view, "registerEvent");

    await view.onOpen();

    // 5 events registered: workspace active-leaf-change/file-open/editor-change,
    // vault modify, metadataCache changed (US5 reliability)
    expect(registerSpy).toHaveBeenCalledTimes(5);
  });

  it("renders scripture text at the top of the expanded details container", async () => {
    const env = createTestEnv([
      {
        path: "Notes/study.md",
        content: `1. Mose 1:1, 2`,
      },
      {
        path: "_System/Bibel/01 1. Mose/1. Mose 1.md",
        content: `###### 1\nErster Beispielvers in Kapitel eins.\n###### 2\nZweiter Beispielvers folgt darauf.`,
      },
    ]);

    const view = new BibleRefsSidebarView(env.leaf);
    await view.onOpen();

    env.setActiveFile("Notes/study.md");
    await view.rescan();

    const items = asFake(view.contentEl).querySelectorAll(".bsc-refs-item");
    expect(items).toHaveLength(1);

    await items[0].click();

    const details = asFake(view.contentEl).querySelectorAll(".bsc-refs-details")[0];
    const scripture = details.querySelectorAll(".bsc-refs-scripture")[0];
    expect(scripture).toBeDefined();
    expect(scripture.textContent).toContain("Erster Beispielvers in Kapitel eins.");
    expect(scripture.textContent).toContain("Zweiter Beispielvers folgt darauf.");
  });

  it("shows one count per passage and follows the index", async () => {
    const env = createTestEnv([{ path: "Notes/study.md", content: `1. Mose 49:14\nJesaja 40:8` }]);
    let jesaja: unknown[] = [];
    const mockIndexer: any = {
      hasCompletedInitialBuild: true,
      mentionsFor: (_book: any, chapter: number, verse: number) => {
        if (chapter === 49 && verse === 14) {
          return [
            { file: { path: "Notes/other.md", basename: "other" }, sourcePath: "Notes/other.md", mention: { offset: 0 } },
            { file: { path: "Notes/another.md", basename: "another" }, sourcePath: "Notes/another.md", mention: { offset: 0 } },
          ];
        }
        return chapter === 40 && verse === 8 ? jesaja : [];
      },
      onUpdate: () => () => {},
    };

    const view = new BibleRefsSidebarView(env.leaf, { indexer: mockIndexer });
    await view.onOpen();
    env.setActiveFile("Notes/study.md");
    await view.rescan();
    await new Promise((r) => setTimeout(r, 0));

    const badges = () => asFake(view.contentEl).querySelectorAll(".bsc-refs-notes-badge");
    expect(badges().map((b) => b.text ?? "")).toEqual(["2", ""]);

    jesaja = [{ file: { path: "Notes/comfort.md", basename: "comfort" }, sourcePath: "Notes/comfort.md", mention: { offset: 0 } }];
    await view.refreshExpanded();
    await new Promise((r) => setTimeout(r, 0));
    expect(badges().map((b) => b.text ?? "")).toEqual(["2", "1"]);
  });

  it("does not destroy DOM rows when active-leaf-change fires for the sidebar itself or unchanged note", async () => {
    const env = createTestEnv([
      {
        path: "Notes/study.md",
        content: `1. Mose 49:14`,
      },
    ]);

    const view = new BibleRefsSidebarView(env.leaf);
    await view.onOpen();

    env.setActiveFile("Notes/study.md");
    await view.rescan();

    const rowBefore = asFake(view.contentEl).querySelector(".bsc-refs-row");
    expect(rowBefore).not.toBeNull();

    // Fire active-leaf-change with the sidebar leaf (user clicked into unfocused sidebar)
    env.fire("active-leaf-change", env.leaf);
    await new Promise((r) => setTimeout(r, 10));

    const rowAfter = asFake(view.contentEl).querySelector(".bsc-refs-row");
    expect(rowAfter).toBe(rowBefore);

    // Fire active-leaf-change for an editor leaf showing the same file
    env.fire("active-leaf-change", { view: {} });
    await new Promise((r) => setTimeout(r, 10));
    const rowAfter2 = asFake(view.contentEl).querySelector(".bsc-refs-row");
    expect(rowAfter2).toBe(rowBefore);
  });

  it.each([
    ["names the note when it has references", "Notes/Predigt 12.05.md", "1. Mose 49:14", "Predigt 12.05"],
    ["names the note when it has no references", "Notes/Einkaufsliste.md", "Milch, Brot", "Einkaufsliste"],
    ["says that no note is active, and names no other, when none is open", null, "1. Mose 49:14", "Keine aktive Notiz"],
  ])("header %s", async (_name, activePath, content, expectedTitle) => {
    const env = createTestEnv([{ path: activePath ?? "Notes/Predigt 12.05.md", content }]);

    const view = new BibleRefsSidebarView(env.leaf);
    await view.onOpen();

    if (activePath) {
      env.setActiveFile(activePath);
      await view.rescan();
    }

    expect(asFake(view.contentEl).querySelector(".bsc-refs-kicker")!.text).toBe("Bibelstellen in Notiz");
    expect(asFake(view.contentEl).querySelector(".bsc-refs-title")!.text).toBe(expectedTitle);
  });

  it("calls onOpenRef when clicking scripture title at top of details", async () => {
    const chapterContent = `---
tags:
  - Bibel
---

# 1. Mose 49

###### 14
Issachar ist ein knochiger Esel.
`;
    const env = createTestEnv([
      {
        path: "Notes/predigt.md",
        content: `1. Mose 49:14`,
      },
      {
        path: "_System/Bibel/01 1. Mose/1. Mose 49.md",
        content: chapterContent,
      },
    ]);

    const openRefSpy = vi.fn();
    const view = new BibleRefsSidebarView(
      env.leaf,
      {
        settings: () => ({ bibleFolder: "_System/Bibel" } as any),
        showRef: openRefSpy,
      },
    );
    await view.onOpen();

    env.setActiveFile("Notes/predigt.md");
    await view.rescan();

    const item = asFake(view.contentEl).querySelector(".bsc-refs-item")!;
    await item.click();

    const scriptureTitle = asFake(view.contentEl).querySelector(".bsc-refs-scripture-title")!;
    expect(scriptureTitle).not.toBeNull();

    await scriptureTitle.click();
    expect(openRefSpy).toHaveBeenCalledTimes(1);
    const calledRef = openRefSpy.mock.calls[0][0];
    expect(calledRef.book.name).toBe("1. Mose");
    expect(calledRef.chapter).toBe(49);
    expect(calledRef.startVerse).toBe(14);
  });

  it("updates immediately on file-open event even when workspace.getActiveFile() lags or is null", async () => {
    const env = createTestEnv([
      {
        path: "Notes/first.md",
        content: `1. Mose 1:1`,
      },
      {
        path: "Notes/second.md",
        content: `Offenbarung 21:4`,
      },
    ]);

    const view = new BibleRefsSidebarView(env.leaf);
    await view.onOpen();

    // Start with first.md
    env.setActiveFile("Notes/first.md");
    await view.rescan();
    expect(asFake(view.contentEl).textContent).toContain("1. Mose 1:1");

    // Simulate file-open for second.md, but workspace.getActiveFile() still returns null or first.md
    env.setActiveFile(null); // lags behind
    const secondFile = env.fileMap.get("Notes/second.md");
    env.fire("file-open", secondFile);

    // Give microtask queue a moment to process
    await new Promise((r) => setTimeout(r, 10));

    expect(asFake(view.contentEl).textContent).toContain("Offenbarung 21:4");
    expect(view.getCurrentFile()?.path).toBe("Notes/second.md");
  });

  it("retains current file references when focus temporarily shifts to non-file UI", async () => {
    const env = createTestEnv([
      {
        path: "Notes/note.md",
        content: `Römer 8:28`,
      },
    ]);

    const view = new BibleRefsSidebarView(env.leaf);
    await view.onOpen();

    env.setActiveFile("Notes/note.md");
    await view.rescan();
    expect(asFake(view.contentEl).textContent).toContain("Römer 8:28");

    // Focus shifts to a non-markdown view (e.g. sidebar leaf or toolbar)
    env.setActiveFile(null);
    await view.rescan();

    // Should NOT clear to inactive state because currentFile is retained
    expect(asFake(view.contentEl).textContent).toContain("Römer 8:28");
    expect(view.getCurrentFile()?.path).toBe("Notes/note.md");
  });

  it("prefers the retained currentFile over an unrelated open markdown leaf when focus leaves note context", async () => {
    const env = createTestEnv([
      { path: "Notes/a.md", content: `1. Mose 1:1` },
      { path: "Notes/b.md", content: `Offenbarung 21:4` },
    ]);
    env.setOpenLeaves(["Notes/a.md", "Notes/b.md"]);

    const view = new BibleRefsSidebarView(env.leaf);
    await view.onOpen();

    env.setActiveFile("Notes/a.md");
    await view.rescan();
    expect(asFake(view.contentEl).textContent).toContain("1. Mose 1:1");

    // Focus shifts away from any editor (e.g. to a non-markdown pane); no active
    // file, no active view. "Notes/b.md" is still open in the background — the
    // sidebar must not jump to it and should keep showing the retained note.
    env.setActiveFile(null);
    await view.rescan();

    expect(view.getCurrentFile()?.path).toBe("Notes/a.md");
    expect(asFake(view.contentEl).textContent).toContain("1. Mose 1:1");
  });

  it("rescans on vault 'modify' event for the active file", async () => {
    const env = createTestEnv([{ path: "Notes/live.md", content: `1. Mose 1:1` }]);

    const view = new BibleRefsSidebarView(env.leaf);
    await view.onOpen();

    env.setActiveFile("Notes/live.md");
    await view.rescan();
    expect(asFake(view.contentEl).textContent).toContain("1. Mose 1:1");

    env.setContent("Notes/live.md", "Offenbarung 21:4");
    env.fireVault("modify", env.fileMap.get("Notes/live.md"));
    await new Promise((r) => setTimeout(r, 300));

    expect(asFake(view.contentEl).textContent).toContain("Offenbarung 21:4");
  });

  it("rescans on metadataCache 'changed' event for the active file", async () => {
    const env = createTestEnv([{ path: "Notes/live2.md", content: `1. Mose 1:1` }]);

    const view = new BibleRefsSidebarView(env.leaf);
    await view.onOpen();

    env.setActiveFile("Notes/live2.md");
    await view.rescan();
    expect(asFake(view.contentEl).textContent).toContain("1. Mose 1:1");

    env.setContent("Notes/live2.md", "Römer 8:28");
    env.fireMetadata("changed", env.fileMap.get("Notes/live2.md"));
    await new Promise((r) => setTimeout(r, 300));

    expect(asFake(view.contentEl).textContent).toContain("Römer 8:28");
  });

  it("ignores vault 'modify' events for files other than the active one", async () => {
    const env = createTestEnv([
      { path: "Notes/active.md", content: `1. Mose 1:1` },
      { path: "Notes/other.md", content: `Jesaja 40:8` },
    ]);

    const view = new BibleRefsSidebarView(env.leaf);
    await view.onOpen();

    env.setActiveFile("Notes/active.md");
    await view.rescan();

    env.setContent("Notes/other.md", "Offenbarung 21:4");
    env.fireVault("modify", env.fileMap.get("Notes/other.md"));
    await new Promise((r) => setTimeout(r, 300));

    expect(asFake(view.contentEl).textContent).toContain("1. Mose 1:1");
    expect(asFake(view.contentEl).textContent).not.toContain("Offenbarung 21:4");
  });
});

describe("BibleRefsSidebarView — the passage as the reader draws it", () => {
  it("draws stanza headings and verse numbers as buttons, like the reader", async () => {
    const env = createTestEnv([
      { path: "Notes/study.md", content: `Psalm 119:8-9` },
      {
        path: "_System/Bibel/19 Psalm/Psalm 119.md",
        content: "###### 8\nAcht erfunden.\n\n##### ב (Bet)\n\n###### 9\nNeun erfunden.",
      },
    ]);
    const view = new BibleRefsSidebarView(env.leaf, { settings: () => mergeSettings(undefined) });
    await view.onOpen();
    env.setActiveFile("Notes/study.md");
    await view.rescan();
    await asFake(view.contentEl).querySelectorAll(".bsc-refs-item")[0].click();

    const passage = asFake(view.contentEl).querySelectorAll(".bsc-passage")[0];
    expect(passage.querySelectorAll(".bsc-stanza").map((s) => s.getAttribute("data-stanza"))).toEqual(["ב (Bet)"]);
    const numbers = passage.querySelectorAll(".bsc-verse-num");
    expect(numbers.map((n) => [n.tag, n.text])).toEqual([["button", "8"], ["button", "9"]]);
    // The letter is no part of verse 8's text.
    expect(passage.textContent).toContain("Acht erfunden.");
    expect(passage.textContent).not.toContain("Acht erfunden. ב");
  });
});
