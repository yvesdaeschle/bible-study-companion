import { describe, it, expect, vi } from "vitest";
import BibleStudyCompanionPlugin from "../../src/main";
import { BibleReaderView, BIBLE_VIEW_TYPE } from "../../src/views/BibleReaderView";
import { mergeSettings } from "../../src/core/settings";

function harness() {
  const handlers: Record<string, ((...args: any[]) => void)[]> = {};

  const reader = Object.create(BibleReaderView.prototype);
  reader.refreshStudy = vi.fn(async () => {});

  const app: any = {
    vault: {
      on: (name: string, fn: (...args: any[]) => void) => {
        (handlers[name] ??= []).push(fn);
        return {};
      },
      getMarkdownFiles: () => [],
      getAbstractFileByPath: () => null,
    },
    workspace: {
      on: () => ({}),
      onLayoutReady: (cb: () => void) => cb(),
      getLeavesOfType: (type: string) => (type === BIBLE_VIEW_TYPE ? [{ view: reader }] : []),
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
    registerDomEvent: () => {},
    register: () => {},
  });

  return { plugin, handlers, reader };
}

describe("refreshMedia", () => {
  it("refreshes the embedded study pane", async () => {
    const h = harness();
    await h.plugin.onload();

    for (const fn of h.handlers["modify"] ?? []) {
      fn({ path: mergeSettings(undefined).mediaIndexPath });
    }
    await new Promise((r) => setTimeout(r, 10));

    expect(h.reader.refreshStudy).toHaveBeenCalledTimes(1);
  });
});
