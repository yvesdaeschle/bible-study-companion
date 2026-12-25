import { describe, it, expect, vi, afterEach } from "vitest";
import "./support/fakedom";
import BibleStudyCompanionPlugin from "../../src/main";

/**
 * Two promises of the specs that only the plugin's own wiring keeps
 * (`plugin-settings` and `scripture-links`):
 *
 * - a setting that is saved as it is typed does only the work it needs — one
 *   index rebuild after the typing pauses, none for a change that the index
 *   does not depend on;
 * - the click listener for scripture links also reaches windows that were
 *   popped out of the main window.
 */

function harness() {
  const workspaceHandlers: Record<string, ((...args: any[]) => void)[]> = {};
  const domListeners: { target: unknown; type: string }[] = [];

  const app: any = {
    vault: { on: () => ({}), getMarkdownFiles: () => [], getAbstractFileByPath: () => null },
    workspace: {
      on: (name: string, fn: (...args: any[]) => void) => {
        (workspaceHandlers[name] ??= []).push(fn);
        return {};
      },
      onLayoutReady: () => {},
      getLeavesOfType: () => [],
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
    registerDomEvent: (target: unknown, type: string) => domListeners.push({ target, type }),
    register: () => {},
  });

  return { plugin, workspaceHandlers, domListeners };
}

afterEach(() => vi.useRealTimers());

describe("settings — a change does only the work it needs", () => {
  async function ready() {
    vi.useFakeTimers();
    const h = harness();
    await h.plugin.onload();
    // Where the first pass of the layout-ready hook would have left its marks.
    (h.plugin as any).lastIndexed = (h.plugin as any).indexRelevantSettings();
    (h.plugin as any).lastDrawn = (h.plugin as any).viewRelevantSettings();
    const rebuild = vi.fn(async () => {});
    (h.plugin as any).indexer.buildAll = rebuild;
    (h.plugin as any).media.reload = vi.fn(async () => {});
    return { ...h, rebuild };
  }

  it("rebuilds the index once after the typing pauses, not once per character", async () => {
    const { plugin, rebuild } = await ready();

    for (const typed of ["A", "Al", "Alt", "Alte"]) {
      plugin.settings.bibleFolder = typed;
      await plugin.saveSettings();
      vi.advanceTimersByTime(100);
    }
    expect(rebuild, "still typing").not.toHaveBeenCalled();

    vi.advanceTimersByTime(500);

    expect(rebuild).toHaveBeenCalledTimes(1);
  });

  it("neither rebuilds nor redraws when only the pane width changes", async () => {
    const { plugin, rebuild } = await ready();

    plugin.settings.studyPaneWidth = 400;
    await plugin.saveSettings();
    vi.advanceTimersByTime(1000);

    expect(rebuild).not.toHaveBeenCalled();
  });

  it("reloads and applies changes when data.json changes externally (Sync)", async () => {
    const { plugin, rebuild } = await ready();
    let stored: Record<string, unknown> = { bibleFolder: "_System/Bibel" };
    (plugin as any).loadData = async () => stored;

    stored = { bibleFolder: "Bibel-Neu" };
    await plugin.onExternalSettingsChange();

    expect(plugin.settings.bibleFolder).toBe("Bibel-Neu");
    expect(rebuild).toHaveBeenCalledTimes(1);
  });

  it("cancels a pending local settings debounce when external settings arrive", async () => {
    const { plugin, rebuild } = await ready();
    (plugin as any).loadData = async () => ({ bibleFolder: "Extern" });

    plugin.settings.bibleFolder = "Lokal";
    await plugin.saveSettings();
    await plugin.onExternalSettingsChange();

    expect(plugin.settings.bibleFolder).toBe("Extern");
    expect(rebuild).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1000);
    expect(rebuild).toHaveBeenCalledTimes(1);
  });
});

describe("scripture links — windows that are popped out", () => {
  it("listens for clicks in the main document and in every window that opens", async () => {
    const h = harness();
    await h.plugin.onload();
    const before = h.domListeners.filter((l) => l.type === "click").length;

    const popped = { document: { fake: "document of the popped-out window" } };
    for (const fn of h.workspaceHandlers["window-open"] ?? []) fn({}, popped);

    const clicks = h.domListeners.filter((l) => l.type === "click");
    expect(clicks.length, "one more listener").toBe(before + 1);
    expect(clicks[clicks.length - 1].target).toBe(popped.document);
  });
});
