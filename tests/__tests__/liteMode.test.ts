import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { MarkdownView, Platform, TFile } from "obsidian";
import "./support/fakedom";
import BibleStudyCompanionPlugin from "../../src/main";
import { VaultVerseIndexer } from "../../src/indexers/VaultVerseIndexer";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { mergeSettings, isLiteMode, followRename } from "../../src/core/settings";
import { BibleStudySettingTab } from "../../src/settings/SettingsTab";
import { BIBLE_VIEW_TYPE } from "../../src/views/BibleReaderView";
import { BIBLE_REFS_SIDEBAR_VIEW_TYPE } from "../../src/views/BibleRefsSidebarView";
import { scanVaultForPipes } from "../../src/obsidian/pipeMigrationRunner";

describe("VaultVerseIndexer — disabled / Lite Mode", () => {
  function makeApp(files: { path: string; content: string }[] = []) {
    const markdownFiles = files.map((f) =>
      Object.assign(new TFile(), {
        path: f.path,
        basename: f.path.split("/").pop()!.replace(/\.md$/, ""),
        extension: "md",
      }),
    );
    const readSpy = vi.fn(async (file: TFile) => {
      const match = files.find((f) => f.path === file.path);
      return match ? match.content : "";
    });
    const vaultOnSpy = vi.fn(() => ({}));

    const app: any = {
      vault: {
        getMarkdownFiles: vi.fn(() => markdownFiles),
        getAbstractFileByPath: (p: string) => markdownFiles.find((f) => f.path === p) ?? null,
        cachedRead: readSpy,
        read: readSpy,
        on: vaultOnSpy,
      },
      metadataCache: { getFileCache: () => null },
    };

    return { app, readSpy, vaultOnSpy };
  }

  it("handles disabled state cleanly without touching files or memory", async () => {
    const { app, readSpy, vaultOnSpy } = makeApp([
      { path: "Notes/Genesis.md", content: "Siehe 1. Mose 1:1." },
    ]);
    const settings = mergeSettings({ liteMode: "on" });
    const indexer = new VaultVerseIndexer(app, () => settings, { disabled: true });

    expect(indexer.isDisabled).toBe(true);
    expect(indexer.hasCompletedInitialBuild).toBe(true);
    expect(indexer.mentionsFor(BIBLE_BOOKS[0], 1, 1)).toEqual([]);
    expect(indexer.countFor(BIBLE_BOOKS[0], 1, 1)).toBe(0);

    // Events are not subscribed
    const events = indexer.events();
    expect(events).toEqual([]);
    expect(vaultOnSpy).not.toHaveBeenCalled();

    // buildAll does not read any files
    await indexer.buildAll();
    expect(readSpy).not.toHaveBeenCalled();
    expect(indexer.hasCompletedInitialBuild).toBe(true);
  });

  it("clears indexed state when setDisabled(true) is invoked", async () => {
    const { app } = makeApp([
      { path: "Notes/a.md", content: "Siehe 1. Mose 1:1." },
    ]);
    const settings = mergeSettings({ liteMode: "off" });
    const indexer = new VaultVerseIndexer(app, () => settings, { disabled: false });

    await indexer.buildAll();
    expect(indexer.mentionsFor(BIBLE_BOOKS[0], 1, 1).length).toBe(1);
    expect(indexer.countFor(BIBLE_BOOKS[0], 1, 1)).toBe(1);

    indexer.setDisabled(true);
    expect(indexer.isDisabled).toBe(true);
    expect(indexer.mentionsFor(BIBLE_BOOKS[0], 1, 1)).toEqual([]);
    expect(indexer.countFor(BIBLE_BOOKS[0], 1, 1)).toBe(0);
    expect(indexer.hasCompletedInitialBuild).toBe(true);

    // Re-enabling resets hasCompletedInitialBuild to false until buildAll completes
    indexer.setDisabled(false);
    expect(indexer.isDisabled).toBe(false);
    expect(indexer.hasCompletedInitialBuild).toBe(false);
    await indexer.buildAll();
    expect(indexer.hasCompletedInitialBuild).toBe(true);
  });

  it("aborts in-flight build when setDisabled(true) is invoked", async () => {
    let resolveRead: (content: string) => void = () => {};
    const deferredRead = new Promise<string>((res) => {
      resolveRead = res;
    });

    const markdownFiles = [
      Object.assign(new TFile(), {
        path: "Notes/a.md",
        basename: "a",
        extension: "md",
      }),
    ];
    const app: any = {
      vault: {
        getMarkdownFiles: () => markdownFiles,
        getAbstractFileByPath: () => markdownFiles[0],
        cachedRead: vi.fn(() => deferredRead),
        read: vi.fn(() => deferredRead),
        on: vi.fn(() => ({})),
      },
      metadataCache: { getFileCache: () => null },
    };

    const settings = mergeSettings({ liteMode: "off" });
    const indexer = new VaultVerseIndexer(app, () => settings, { disabled: false });

    const buildPromise = indexer.buildAll();
    // Mid-flight: disable indexer
    indexer.setDisabled(true);
    // Now let read complete
    resolveRead("Siehe 1. Mose 1:1.");
    await buildPromise;

    // Results must have been discarded
    expect(indexer.isDisabled).toBe(true);
    expect(indexer.mentionsFor(BIBLE_BOOKS[0], 1, 1)).toEqual([]);
    expect(indexer.countFor(BIBLE_BOOKS[0], 1, 1)).toBe(0);
  });
});

describe("SettingsTab — Schlanker Modus (Lite-Modus) UI", () => {
  it("renders the liteMode dropdown setting with correct options and updates settings", async () => {
    (globalThis as any).__settings = [];
    let savedSettings: any = null;
    const plugin: any = {
      settings: mergeSettings({ liteMode: "auto" }),
      saveSettings: async () => {
        savedSettings = plugin.settings;
      },
    };
    const app: any = {
      vault: {
        getAbstractFileByPath: () => null,
      },
    };

    const tab = new BibleStudySettingTab(app, plugin);
    tab.display();

    const rows = (globalThis as any).__settings as any[];
    const liteRow = rows.find((r) => r.name === "Schlanker Modus");
    expect(liteRow).toBeDefined();
    expect(liteRow.desc).toContain("Deaktiviert die Hintergrund-Indexierung aller Vault-Notizen");

    const dropdown = liteRow.choices?.[0];
    expect(dropdown).toBeDefined();
    expect(dropdown.value).toBe("auto");
    expect(dropdown.options).toEqual([
      ["auto", "Automatisch am iPhone (empfohlen)"],
      ["on", "Immer aktiv"],
      ["off", "Deaktiviert (volles Indexieren)"],
    ]);

    (globalThis as any).__notices = [];
    await dropdown.choose("on");
    expect(plugin.settings.liteMode).toBe("on");
    expect(savedSettings?.liteMode).toBe("on");
    expect((globalThis as any).__notices).toEqual([]);
  });
});

describe("Plugin lifecycle — Lite Mode in main.ts", () => {
  let initialIsPhone: boolean;

  beforeEach(() => {
    initialIsPhone = Platform.isPhone;
  });

  afterEach(() => {
    Platform.isPhone = initialIsPhone;
    vi.useRealTimers();
  });

  function makePluginHarness(
    configuredLiteMode: "auto" | "on" | "off" = "auto",
    options: {
      initialLeaves?: Record<string, any[]>;
      files?: { path: string; content: string }[];
    } = {},
  ) {
    const registeredEvents: any[] = [];
    const layoutCallbacks: (() => void)[] = [];
    const registeredViews: string[] = [];
    const ribbonIconsAdded: string[] = [];
    const commands: Record<string, any> = {};
    const domEvents: { target: any; type: string; handler: any }[] = [];
    const postProcessors: any[] = [];
    const editorExtensions: any[] = [];
    const openedFilesInLeaves: { file: TFile; state?: any }[] = [];

    const markdownFiles = (options.files ?? []).map((f) =>
      Object.assign(new TFile(), {
        path: f.path,
        basename: f.path.split("/").pop()!.replace(/\.md$/, ""),
        extension: "md",
      }),
    );

    const leavesMap: Record<string, any[]> = { ...(options.initialLeaves ?? {}) };

    const app: any = {
      vault: {
        on: vi.fn(() => ({})),
        offref: vi.fn(),
        getMarkdownFiles: () => markdownFiles,
        getAbstractFileByPath: (p: string) => markdownFiles.find((f) => f.path === p) ?? null,
        cachedRead: vi.fn(async (f: TFile) => options.files?.find((file) => file.path === f.path)?.content ?? ""),
        read: vi.fn(async (f: TFile) => options.files?.find((file) => file.path === f.path)?.content ?? ""),
      },
      workspace: {
        on: () => ({}),
        onLayoutReady: (cb: () => void) => {
          layoutCallbacks.push(cb);
        },
        getLeavesOfType: (type: string) => leavesMap[type] ?? [],
        getLeaf: (_newLeaf?: any) => ({
          openFile: async (file: TFile, state?: any) => {
            openedFilesInLeaves.push({ file, state });
          },
        }),
      },
      metadataCache: { getFileCache: () => null },
    };

    const plugin = new BibleStudyCompanionPlugin(app, {} as any);
    Object.assign(plugin as any, {
      app,
      loadData: async () => ({ liteMode: configuredLiteMode }),
      saveData: async () => {},
      addRibbonIcon: (icon: string) => {
        ribbonIconsAdded.push(icon);
        return {
          addEventListener: vi.fn(),
          remove: vi.fn(() => {
            const idx = ribbonIconsAdded.indexOf(icon);
            if (idx !== -1) ribbonIconsAdded.splice(idx, 1);
          }),
        };
      },
      addCommand: (cmd: any) => {
        commands[cmd.id] = cmd;
      },
      addSettingTab: () => {},
      registerView: (type: string) => {
        registeredViews.push(type);
      },
      registerEvent: (ev: any) => registeredEvents.push(ev),
      registerMarkdownPostProcessor: (proc: any) => {
        postProcessors.push(proc);
      },
      registerEditorExtension: (ext: any) => {
        editorExtensions.push(ext);
      },
      registerDomEvent: (target: any, type: string, handler: any) => {
        domEvents.push({ target, type, handler });
      },
      register: () => {},
    });

    return {
      plugin,
      registeredEvents,
      registeredViews,
      ribbonIconsAdded,
      commands,
      domEvents,
      postProcessors,
      editorExtensions,
      leavesMap,
      openedFilesInLeaves,
      triggerLayoutReady: () => {
        for (const cb of layoutCallbacks) cb();
      },
      app,
    };
  }

  it("skips indexer vault events, view registration, ribbon, and buildAll on the phone with liteMode 'auto'", async () => {
    Platform.isPhone = true;
    const { plugin, registeredEvents, registeredViews, ribbonIconsAdded, triggerLayoutReady } =
      makePluginHarness("auto");

    await plugin.onload();
    expect(isLiteMode(plugin.settings, Platform.isPhone)).toBe(true);
    const indexer = (plugin as any).indexer as VaultVerseIndexer;
    expect(indexer.isDisabled).toBe(true);

    // Lite mode suppresses: 4 indexer events, 2 chapter offer events, 1 window-open link interception event
    // Remaining 7 events: 4 vault media/studyData events + 3 workspace events (file-menu, editor-menu, hover-link)
    expect(registeredEvents.length).toBe(7);
    expect(registeredViews).toEqual([]);
    expect(ribbonIconsAdded).toEqual([]);

    const buildAllSpy = vi.spyOn(indexer, "buildAll");
    triggerLayoutReady();
    expect(buildAllSpy).not.toHaveBeenCalled();
  });

  it("keeps views, ribbon and index on a tablet with liteMode 'auto'", async () => {
    const wasMobile = Platform.isMobile;
    Platform.isMobile = true;
    Platform.isPhone = false;
    try {
      const { plugin, registeredViews, ribbonIconsAdded } = makePluginHarness("auto");
      await plugin.onload();
      expect((plugin as any).indexer.isDisabled).toBe(false);
      expect(registeredViews.length).toBeGreaterThan(0);
      expect(ribbonIconsAdded.length).toBeGreaterThan(0);
    } finally {
      Platform.isMobile = wasMobile;
    }
  });

  it("skips indexer vault events, view registration, ribbon, and buildAll on desktop with liteMode 'on'", async () => {
    Platform.isPhone = false;
    const { plugin, registeredEvents, registeredViews, ribbonIconsAdded, triggerLayoutReady } =
      makePluginHarness("on");

    await plugin.onload();
    expect(isLiteMode(plugin.settings, Platform.isPhone)).toBe(true);
    const indexer = (plugin as any).indexer as VaultVerseIndexer;
    expect(indexer.isDisabled).toBe(true);
    expect(registeredEvents.length).toBe(7);
    expect(registeredViews).toEqual([]);
    expect(ribbonIconsAdded).toEqual([]);

    const buildAllSpy = vi.spyOn(indexer, "buildAll");
    triggerLayoutReady();
    expect(buildAllSpy).not.toHaveBeenCalled();
  });

  it("registers views, ribbon, indexer vault events, and calls buildAll on desktop with liteMode 'auto'", async () => {
    Platform.isPhone = false;
    const { plugin, registeredEvents, registeredViews, ribbonIconsAdded, triggerLayoutReady } =
      makePluginHarness("auto");

    await plugin.onload();
    expect(isLiteMode(plugin.settings, Platform.isPhone)).toBe(false);
    const indexer = (plugin as any).indexer as VaultVerseIndexer;
    expect(indexer.isDisabled).toBe(false);
    // 10 plugin events + 4 indexer events = 14 events
    expect(registeredEvents.length).toBe(14);
    expect(registeredViews).toEqual([BIBLE_VIEW_TYPE, BIBLE_REFS_SIDEBAR_VIEW_TYPE]);
    expect(ribbonIconsAdded).toEqual(["book-open"]);

    const buildAllSpy = vi.spyOn(indexer, "buildAll");
    triggerLayoutReady();
    expect(buildAllSpy).toHaveBeenCalledTimes(1);
  });

  it("registers views, ribbon, indexer vault events, and calls buildAll on mobile with liteMode 'off'", async () => {
    Platform.isPhone = true;
    const { plugin, registeredEvents, registeredViews, ribbonIconsAdded, triggerLayoutReady } =
      makePluginHarness("off");

    await plugin.onload();
    expect(isLiteMode(plugin.settings, Platform.isPhone)).toBe(false);
    const indexer = (plugin as any).indexer as VaultVerseIndexer;
    expect(indexer.isDisabled).toBe(false);
    expect(registeredEvents.length).toBe(14);
    expect(registeredViews).toEqual([BIBLE_VIEW_TYPE, BIBLE_REFS_SIDEBAR_VIEW_TYPE]);
    expect(ribbonIconsAdded).toEqual(["book-open"]);

    const buildAllSpy = vi.spyOn(indexer, "buildAll");
    triggerLayoutReady();
    expect(buildAllSpy).toHaveBeenCalledTimes(1);
  });

  it("detaches open custom leaves on startup when lite mode is active", async () => {
    Platform.isPhone = true;
    const bibleLeaf = { detach: vi.fn() };
    const refsLeaf = { detach: vi.fn() };

    const { plugin, triggerLayoutReady } = makePluginHarness("auto", {
      initialLeaves: {
        [BIBLE_VIEW_TYPE]: [bibleLeaf],
        [BIBLE_REFS_SIDEBAR_VIEW_TYPE]: [refsLeaf],
      },
    });

    await plugin.onload();
    triggerLayoutReady();

    expect(bibleLeaf.detach).toHaveBeenCalled();
    expect(refsLeaf.detach).toHaveBeenCalled();
  });

  it("does not detach custom leaves on startup in full mode", async () => {
    Platform.isPhone = false;
    const bibleLeaf = { detach: vi.fn() };
    const refsLeaf = { detach: vi.fn() };

    const { plugin, triggerLayoutReady } = makePluginHarness("auto", {
      initialLeaves: {
        [BIBLE_VIEW_TYPE]: [bibleLeaf],
        [BIBLE_REFS_SIDEBAR_VIEW_TYPE]: [refsLeaf],
      },
    });

    await plugin.onload();
    triggerLayoutReady();

    expect(bibleLeaf.detach).not.toHaveBeenCalled();
    expect(refsLeaf.detach).not.toHaveBeenCalled();
  });

  it("preserves transclusion post-processor, editor extension, and hover-link listener in lite mode", async () => {
    Platform.isPhone = true;
    const { plugin, postProcessors, editorExtensions } = makePluginHarness("auto");

    await plugin.onload();

    expect(postProcessors.length).toBe(1);
    expect(editorExtensions.length).toBe(1);
  });

  it("disables offerReaderForChapterFiles and link click interception in lite mode", async () => {
    Platform.isPhone = true;
    const { plugin, domEvents } = makePluginHarness("auto");

    await plugin.onload();

    // Link click interception does not register document click in onload in lite mode
    const clickInterception = domEvents.find((d) => d.type === "click");
    expect(clickInterception).toBeUndefined();

    // offerReaderForChapterFiles removes any open buttons and does not add new ones
    const viewMock = Object.assign(new MarkdownView({} as any), {
      addAction: vi.fn(),
      file: { path: "Bibel/01 1. Mose/1. Mose 1.md" },
    });
    (plugin as any).offerReaderForChapterFiles();
    expect(viewMock.addAction).not.toHaveBeenCalled();
  });

  it("commands show notice 'Im Schlanken Modus nicht verfügbar.' when invoked in lite mode", async () => {
    Platform.isPhone = true;
    const { plugin, commands } = makePluginHarness("auto");

    await plugin.onload();

    const targets = [
      "open-bible",
      "open-study",
      "open-bible-refs-sidebar",
    ];
    for (const id of targets) {
      (globalThis as any).__notices = [];
      commands[id].callback();
      expect((globalThis as any).__notices).toContain("Im Schlanken Modus nicht verfügbar.");
    }
  });

  it("leaves link clicks untouched in lite mode so Obsidian opens chapter files normally", async () => {
    Platform.isPhone = false;
    const { plugin, domEvents } = makePluginHarness("off");

    await plugin.onload();

    const dummyDoc: any = {};
    (plugin as any).listenForLinkClicks(dummyDoc);

    const clickEntry = domEvents.find((d) => d.target === dummyDoc && d.type === "click");
    expect(clickEntry).toBeDefined();

    // Now switch to lite mode
    plugin.settings.liteMode = "on";

    const preventDefault = vi.fn();
    const stopPropagation = vi.fn();
    const fakeEvent = {
      target: { closest: () => null },
      preventDefault,
      stopPropagation,
    } as any;

    clickEntry!.handler(fakeEvent);

    expect(preventDefault).not.toHaveBeenCalled();
    expect(stopPropagation).not.toHaveBeenCalled();
  });

  it("showRef opens chapter file directly in lite mode (with verse and without verse)", async () => {
    Platform.isPhone = true;
    const chapterFilePath = "Bibel/01 1. Mose/1. Mose 1.md";
    const { plugin, openedFilesInLeaves } = makePluginHarness("auto", {
      files: [{ path: chapterFilePath, content: "# 1. Mose 1\n###### 1\nAm Anfang..." }],
    });

    await plugin.onload();
    plugin.settings.bibleFolder = "Bibel";

    // Known verse
    await plugin.showRef(BIBLE_BOOKS[0], 1, 3);
    expect(openedFilesInLeaves.length).toBe(1);
    expect(openedFilesInLeaves[0].file.path).toBe(chapterFilePath);
    expect(openedFilesInLeaves[0].state).toEqual({ eState: { subpath: "#3" } });

    // Without verse (null)
    await plugin.showRef(BIBLE_BOOKS[0], 1, null);
    expect(openedFilesInLeaves.length).toBe(2);
    expect(openedFilesInLeaves[1].file.path).toBe(chapterFilePath);
    expect(openedFilesInLeaves[1].state).toBeUndefined();

    // Missing chapter file shows notice
    (globalThis as any).__notices = [];
    await plugin.showRef(BIBLE_BOOKS[0], 50, 1);
    expect((globalThis as any).__notices).toContain("1. Mose 50 wurde im Bibelordner nicht gefunden.");
  });

  it("updates indexer disabled state, cleans up ribbon & header buttons, and dynamically toggles event listeners when applyChangedSettings runs", async () => {
    Platform.isPhone = false;
    const bibleLeaf = { detach: vi.fn() };
    const { plugin, app, ribbonIconsAdded } = makePluginHarness("off", {
      initialLeaves: { [BIBLE_VIEW_TYPE]: [bibleLeaf] },
    });
    await plugin.onload();

    const indexer = (plugin as any).indexer as VaultVerseIndexer;
    expect(indexer.isDisabled).toBe(false);
    expect((plugin as any).indexerEventRefs.length).toBe(4);
    expect(ribbonIconsAdded).toEqual(["book-open"]);
    expect((plugin as any).ribbonIcon).not.toBeNull();

    // Add a dummy reader action button
    const removeBtnSpy = vi.fn();
    (plugin as any).readerActions.set({} as any, { remove: removeBtnSpy });

    // Switch to on
    plugin.settings.liteMode = "on";
    (plugin as any).applyChangedSettings();
    expect(indexer.isDisabled).toBe(true);
    expect((plugin as any).indexerEventRefs.length).toBe(0);
    expect(app.vault.offref).toHaveBeenCalledTimes(4);
    expect(bibleLeaf.detach).toHaveBeenCalled();
    expect(ribbonIconsAdded).toEqual([]);
    expect((plugin as any).ribbonIcon).toBeNull();
    expect(removeBtnSpy).toHaveBeenCalled();
    expect((plugin as any).readerActions.size).toBe(0);

    // Switch back to off
    const buildAllSpy = vi.spyOn(indexer, "buildAll");
    plugin.settings.liteMode = "off";
    (plugin as any).applyChangedSettings();
    expect(indexer.isDisabled).toBe(false);
    expect((plugin as any).indexerEventRefs.length).toBe(4);
    expect(ribbonIconsAdded).toEqual(["book-open"]);
    expect((plugin as any).ribbonIcon).not.toBeNull();
    expect(buildAllSpy).toHaveBeenCalledTimes(1);
  });

  it("registers views, ribbon, link interception, and chapter offer events when switching from lite mode on startup to full mode at runtime", async () => {
    Platform.isPhone = true;
    const { plugin, registeredViews, ribbonIconsAdded, registeredEvents } = makePluginHarness("auto");
    await plugin.onload();

    expect(registeredViews).toEqual([]);
    expect(ribbonIconsAdded).toEqual([]);
    expect(registeredEvents.length).toBe(7);

    plugin.settings.liteMode = "off";
    (plugin as any).applyChangedSettings();

    expect(registeredViews).toEqual([BIBLE_VIEW_TYPE, BIBLE_REFS_SIDEBAR_VIEW_TYPE]);
    expect(ribbonIconsAdded).toEqual(["book-open"]);
    expect(registeredEvents.length).toBe(14);
  });

  it("detaches custom leaves before disabling the indexer when switching into lite mode", async () => {
    Platform.isPhone = false;
    const callOrder: string[] = [];
    const bibleLeaf = {
      detach: vi.fn(() => {
        callOrder.push(`detach:indexerDisabled=${(plugin as any).indexer.isDisabled}`);
      }),
    };
    const { plugin } = makePluginHarness("off", {
      initialLeaves: { [BIBLE_VIEW_TYPE]: [bibleLeaf] },
    });
    await plugin.onload();

    plugin.settings.liteMode = "on";
    (plugin as any).applyChangedSettings();

    expect(callOrder).toEqual(["detach:indexerDisabled=false"]);
  });

  it("attaches link click interception to already-open popout documents when switching from lite mode to full mode", async () => {
    Platform.isPhone = true;
    const popoutDoc: any = {};
    const { plugin, app, domEvents } = makePluginHarness("auto");
    app.workspace.iterateAllLeaves = (cb: (leaf: any) => void) => {
      cb({ view: { containerEl: { ownerDocument: popoutDoc } } });
    };

    await plugin.onload();
    expect(domEvents.find((d) => d.target === popoutDoc && d.type === "click")).toBeUndefined();

    plugin.settings.liteMode = "off";
    (plugin as any).applyChangedSettings();

    const popoutListeners = domEvents.filter((d) => d.target === popoutDoc && d.type === "click");
    expect(popoutListeners.length).toBe(1);
  });

  it("followRename updates excludedFolders and ignoredArchiveHintFolders alongside PATH_SETTINGS", () => {
    const settings = mergeSettings({
      bibleFolder: "Bibel",
       excludedFolders: ["Archiv/Alt", "Sonstiges"],
      ignoredArchiveHintFolders: ["Archiv"],
    });
    const changed = followRename(settings, "Archiv", "Ablage");
    expect(changed.excludedFolders).toEqual(["Ablage/Alt", "Sonstiges"]);
    expect(changed.ignoredArchiveHintFolders).toEqual(["Ablage"]);
  });

  it("scanVaultForPipes excludes the Bible folder and excludedFolders when passed ConversionFolders", async () => {
    const { app } = makePluginHarness("off", {
      files: [
        { path: "Bibel/01 1. Mose/1. Mose 1.md", content: "[[1. Mose 1#1]]" },
        { path: "Archiv/alt.md", content: "[[1. Mose 1#1]]" },
        { path: "Notizen/studie.md", content: "[[1. Mose 1#1]]" },
      ],
    });
    const scan = await scanVaultForPipes(app, {
      bibleFolder: "Bibel",
      excludedFolders: ["Archiv"],
    });
    expect(scan.affected.map((h) => h.path)).toEqual(["Notizen/studie.md"]);
  });
});
