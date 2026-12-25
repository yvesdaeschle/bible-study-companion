import { describe, it, expect } from "vitest";
import { BibleReaderView } from "../../src/views/BibleReaderView";
import { mergeSettings } from "../../src/core/settings";

describe("BibleReaderView omnibox responsive placeholder", () => {
  it("adapts placeholder between wide and narrow layout", async () => {
    const app: any = {
      vault: {
        on: () => ({}),
        getAbstractFileByPath: () => null,
        cachedRead: async () => "",
        getResourcePath: () => "",
      },
      metadataCache: { getFirstLinkpathDest: () => null, getFileCache: () => null },
      workspace: { requestSaveLayout: () => {} },
    };
    const indexer: any = { countFor: () => 0, mentionsFor: () => [], onUpdate: () => () => {} };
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

    const omniInput = (view as any).omniEl as HTMLInputElement;

    Object.defineProperty((view as any).contentEl, "clientWidth", { value: 400, configurable: true });
    view.onResize();
    expect(omniInput.placeholder).toBe("Bibelstelle … z. B. 1Mo 49:14");

    Object.defineProperty((view as any).contentEl, "clientWidth", { value: 900, configurable: true });
    view.onResize();
    expect(omniInput.placeholder).toBe("Bibelstelle … z. B. 1Mo 49:14 · Joh 3 · Judas");

    await view.onClose();
  });

  it("collapses omnibox below 780px and expands on focus", async () => {
    const app: any = {
      vault: {
        on: () => ({}),
        getAbstractFileByPath: () => null,
        cachedRead: async () => "",
        getResourcePath: () => "",
      },
      metadataCache: { getFirstLinkpathDest: () => null, getFileCache: () => null },
      workspace: { requestSaveLayout: () => {} },
    };
    const indexer: any = { countFor: () => 0, mentionsFor: () => [], onUpdate: () => () => {} };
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

    const omniWrapper = (view as any).contentEl.querySelector(".bsc-omnibox") as HTMLElement;
    const omniInput = (view as any).omniEl as HTMLInputElement;
    const closeBtn = omniWrapper.querySelector(".bsc-omnibox-close") as HTMLButtonElement;

    expect(omniWrapper).not.toBeNull();
    expect(closeBtn).not.toBeNull();

    Object.defineProperty((view as any).contentEl, "clientWidth", { value: 720, configurable: true });
    view.onResize();
    expect((view as any).contentEl.classList.contains("is-compact-header")).toBe(true);

    Object.defineProperty((view as any).contentEl, "clientWidth", { value: 850, configurable: true });
    view.onResize();
    expect((view as any).contentEl.classList.contains("is-compact-header")).toBe(false);

    Object.defineProperty((view as any).contentEl, "clientWidth", { value: 400, configurable: true });
    view.onResize();
    expect((view as any).contentEl.classList.contains("is-compact-header")).toBe(true);

    let focused = false;
    omniInput.focus = () => {
      focused = true;
    };
    omniWrapper.click();
    expect(focused).toBe(true);

    omniInput.value = "1Mo 1:1";
    omniInput.dispatchEvent(new Event("input"));
    expect(omniWrapper.classList.contains("has-value")).toBe(true);

    let blurred = false;
    omniInput.blur = () => {
      blurred = true;
    };
    closeBtn.click();
    expect(omniInput.value).toBe("");
    expect(omniWrapper.classList.contains("has-value")).toBe(false);
    expect(blurred).toBe(true);

    await view.onClose();
  });
});
