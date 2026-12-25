import { describe, it, expect } from "vitest";
import { SplitHandle } from "../../src/views/splitHandle";
import { STUDY_WIDTH_DEFAULT, STUDY_WIDTH_MIN, STUDY_WIDTH_STEP } from "../../src/core/studyWidth";
import { El } from "../__tests__/support/fakedom";

/**
 * The draggable edge between the text and the study pane, on its own.
 *
 * The reader's tests (`studyWidth.reader.test.ts`) cover it wired into the view;
 * this is what only became possible with a seam: the handle without a reader.
 */

function make(initialWidth = 400) {
  const handle = new El();
  const split = new El();
  // The split shares 1200 pixels, from x = 100 to x = 1300.
  split.getBoundingClientRect = () => ({ left: 100, right: 1300, width: 1200 }) as DOMRect;
  const doc = {} as Document;

  const listeners: { type: string; target: unknown; callback: (event: any) => void }[] = [];
  const saved: number[] = [];
  new SplitHandle({
    handleEl: handle as unknown as HTMLElement,
    splitEl: split as unknown as HTMLElement,
    doc,
    listen: (target, type, callback) => listeners.push({ type, target, callback }),
    initialWidth,
    save: async (width) => {
      saved.push(width);
    },
  });

  const fire = (type: string, event: Record<string, unknown> = {}) => {
    for (const l of listeners.filter((l) => l.type === type)) {
      l.callback({ preventDefault() {}, button: 0, pointerId: 1, ...event });
    }
  };
  const width = () => split.style.getPropertyValue("--bsc-study-width");
  return { handle, split, doc, listeners, saved, fire, width };
}

describe("SplitHandle", () => {
  it("shows the width it starts with, on the split and on the handle", () => {
    const { width, handle } = make(420);
    expect(width()).toBe("420px");
    expect(handle.getAttribute("aria-valuenow")).toBe("420");
  });

  it("hears the press on the handle, and movement and release on the document", () => {
    const { listeners, handle, doc } = make();
    const targets = (type: string) => listeners.filter((l) => l.type === type).map((l) => l.target);

    expect(targets("pointerdown")).toEqual([handle]);
    expect(targets("pointermove")).toEqual([doc]);
    expect(targets("pointerup")).toEqual([doc]);
    expect(targets("pointercancel")).toEqual([doc]);
  });

  it("follows the pointer while dragging and hands the width over once, on release", () => {
    const { fire, width, saved } = make();
    fire("pointerdown");
    fire("pointermove", { clientX: 900 });
    expect(width()).toBe("400px");
    fire("pointermove", { clientX: 850 });
    expect(width()).toBe("450px");
    expect(saved, "nothing handed over mid-drag").toEqual([]);

    fire("pointerup");
    expect(saved).toEqual([450]);
  });

  it("ignores movement without a press, and a second pointer while the first one drags", () => {
    const { fire, width } = make();
    fire("pointermove", { clientX: 900 });
    expect(width()).toBe("400px");

    fire("pointerdown", { pointerId: 1 });
    fire("pointermove", { pointerId: 2, clientX: 500 });
    expect(width()).toBe("400px");
  });

  it("steps by the arrow keys — left widens, right narrows — and hands each step over", () => {
    const { fire, width, saved } = make(400);
    fire("keydown", { key: "ArrowLeft" });
    expect(width()).toBe(`${400 + STUDY_WIDTH_STEP}px`);
    fire("keydown", { key: "ArrowRight" });
    expect(width()).toBe("400px");
    expect(saved).toEqual([400 + STUDY_WIDTH_STEP, 400]);
  });

  it("does nothing for other keys", () => {
    const { fire, width, saved } = make(400);
    fire("keydown", { key: "a" });
    expect(width()).toBe("400px");
    expect(saved).toEqual([]);
  });

  it("does not go below the narrowest width", () => {
    const { fire, width } = make(STUDY_WIDTH_MIN);
    fire("keydown", { key: "ArrowRight" });
    expect(width()).toBe(`${STUDY_WIDTH_MIN}px`);
  });

  it("goes back to the default width on a double click", () => {
    const { fire, width, saved } = make(600);
    fire("dblclick");
    expect(width()).toBe(`${STUDY_WIDTH_DEFAULT}px`);
    expect(saved).toEqual([STUDY_WIDTH_DEFAULT]);
  });
});

/** E22: the iPad upright gives the pane 40 % until the edge has been dragged. */
describe("SplitHandle — a width of one's own", () => {
  it("marks the split only when the width differs from the default", () => {
    expect(make(STUDY_WIDTH_DEFAULT).split.hasClass("has-own-width")).toBe(false);
    expect(make(420).split.hasClass("has-own-width")).toBe(true);
  });
});
