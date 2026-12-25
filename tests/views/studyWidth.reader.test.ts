import { describe, it, expect } from "vitest";
import { BibleReaderView } from "../../src/views/BibleReaderView";
import { mergeSettings, type BibleStudySettings } from "../../src/core/settings";
import { STUDY_WIDTH_DEFAULT, STUDY_WIDTH_STEP } from "../../src/core/studyWidth";
import { El, fakeDokument } from "../__tests__/support/fakedom";
import { TFile } from "obsidian";

/**
 * Dragging the edge of „Persönliches Studium“.
 *
 * The pane used to be fixed at 330 pixels. The limits are tested in
 * `tests/core/studyWidth.test.ts`; this is about what only the view does:
 * where the handle sits, when the width is applied, and when it is saved.
 */

const app: any = {
  vault: {
    on: () => ({}),
    getAbstractFileByPath: (p: string) => {
      const f = new TFile();
      f.path = p;
      return f;
    },
    cachedRead: () => Promise.resolve("# X\n\n***\n\n###### 1\nEin Vers.\n"),
  },
  metadataCache: { getFirstLinkpathDest: () => null },
  workspace: { requestSaveLayout: () => {} },
};
const indexer: any = { countFor: () => 0, notesFor: () => [], chapterMentionsFor: () => [], mentionsFor: () => [], onUpdate: () => () => {} };
const media: any = { forVerse: () => [], resolve: () => null };

async function buildView(stored: Partial<BibleStudySettings> = {}) {
  // One object for the whole test, as the plugin hands out: a dragged width
  // is written into it.
  const settings = mergeSettings(stored);
  const saved: number[] = [];
  const view = new BibleReaderView(
    { app } as any,
    {
      settings: () => settings,
      indexer,
      media,
      excludeFolder: async () => {},
      persistSettings: async () => {
      saved.push(settings.studyPaneWidth);
    },
    },
  );
  (view as any).app = app;
  await view.onOpen();

  const split = (view as any).splitEl as El;
  // The split shares 1200 pixels, from x = 100 to x = 1300.
  split.getBoundingClientRect = () => ({ left: 100, right: 1300, width: 1200 }) as DOMRect;

  const fire = (type: string, event: Record<string, unknown> = {}) =>
    (view as any).fireDomEvent(type, { preventDefault() {}, button: 0, pointerId: 1, ...event });
  const width = () => split.style.getPropertyValue("--bsc-study-width");
  return { view, settings, saved, split, fire, width };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe("BibleReaderView — width of the study pane", () => {
  it("puts the handle between the text and the pane", async () => {
    const { split } = await buildView();
    const order = split.children.map((child) => child.cls.split(/\s+/)[0]);
    expect(order).toEqual(["bsc-body", "bsc-split-handle", "bsc-study"]);
  });

  /*
   * Found in the test vault: with the handle alone listening, a drag moved the
   * edge 18 points and then stopped hearing the pointer — the pane had slid
   * out from under it. Only the press belongs to the handle.
   */
  it("hears movement and release on the document, the press on the handle", async () => {
    const { view, split } = await buildView();
    const handle = split.children.find((child) => child.cls.includes("bsc-split-handle"));
    const targets = (type: string) =>
      ((view as any).domEreignisse as { typ: string; target: unknown }[])
        .filter((e) => e.typ === type)
        .map((e) => e.target);

    expect(targets("pointerdown")).toEqual([handle]);
    expect(targets("pointermove")).toEqual([fakeDokument]);
    expect(targets("pointerup")).toEqual([fakeDokument]);
    expect(targets("pointercancel")).toEqual([fakeDokument]);
  });

  it("opens at the stored width", async () => {
    const { width } = await buildView({ studyPaneWidth: 420 });
    expect(width()).toBe("420px");
  });

  it("opens at the old width for a configuration without one", async () => {
    const { width } = await buildView();
    expect(width()).toBe(`${STUDY_WIDTH_DEFAULT}px`);
  });

  it("follows the pointer while dragging, and saves once on release", async () => {
    const { fire, width, saved, settings } = await buildView();
    fire("pointerdown");
    fire("pointermove", { clientX: 900 });
    expect(width()).toBe("400px");
    fire("pointermove", { clientX: 850 });
    expect(width()).toBe("450px");
    expect(saved, "nothing saved mid-drag").toEqual([]);

    fire("pointerup");
    await settle();
    expect(settings.studyPaneWidth).toBe(450);
    expect(saved).toEqual([450]);
  });

  it("ignores pointer movement without a press on the handle", async () => {
    const { fire, width } = await buildView();
    fire("pointermove", { clientX: 900 });
    expect(width()).toBe(`${STUDY_WIDTH_DEFAULT}px`);
  });

  it("ignores a second pointer while the first one drags", async () => {
    const { fire, width } = await buildView();
    fire("pointerdown", { pointerId: 1 });
    fire("pointermove", { pointerId: 2, clientX: 900 });
    expect(width()).toBe(`${STUDY_WIDTH_DEFAULT}px`);
  });

  it("does not start with the right mouse button", async () => {
    const { fire, width } = await buildView();
    fire("pointerdown", { button: 2 });
    fire("pointermove", { clientX: 900 });
    expect(width()).toBe(`${STUDY_WIDTH_DEFAULT}px`);
  });

  it("stops dragging when the pointer is cancelled — and keeps what it had", async () => {
    const { fire, width, saved } = await buildView();
    fire("pointerdown");
    fire("pointermove", { clientX: 900 });
    fire("pointercancel");
    await settle();
    fire("pointermove", { clientX: 700 });
    expect(width()).toBe("400px");
    expect(saved).toEqual([400]);
  });

  it("widens with the left arrow and narrows with the right one", async () => {
    const { fire, width, saved } = await buildView();
    fire("keydown", { key: "ArrowLeft" });
    expect(width()).toBe(`${STUDY_WIDTH_DEFAULT + STUDY_WIDTH_STEP}px`);
    fire("keydown", { key: "ArrowRight" });
    fire("keydown", { key: "ArrowRight" });
    expect(width()).toBe(`${STUDY_WIDTH_DEFAULT - STUDY_WIDTH_STEP}px`);
    await settle();
    expect(saved.at(-1)).toBe(STUDY_WIDTH_DEFAULT - STUDY_WIDTH_STEP);
  });

  it("leaves other keys alone", async () => {
    let prevented = false;
    const { fire, width, saved } = await buildView();
    fire("keydown", { key: "Enter", preventDefault: () => (prevented = true) });
    await settle();
    expect(width()).toBe(`${STUDY_WIDTH_DEFAULT}px`);
    expect(saved).toEqual([]);
    expect(prevented).toBe(false);
  });

  it("goes back to the old width on a double click", async () => {
    const { fire, width, saved } = await buildView({ studyPaneWidth: 600 });
    fire("dblclick");
    await settle();
    expect(width()).toBe(`${STUDY_WIDTH_DEFAULT}px`);
    expect(saved).toEqual([STUDY_WIDTH_DEFAULT]);
  });

  it("does not save when nothing changed", async () => {
    const { fire, saved } = await buildView();
    fire("dblclick");
    await settle();
    expect(saved).toEqual([]);
  });
});
