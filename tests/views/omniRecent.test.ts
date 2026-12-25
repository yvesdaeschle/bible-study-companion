import { describe, expect, it } from "vitest";
import { drawReaderNav, type ReaderNavHost } from "../../src/views/readerNav";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { El } from "../__tests__/support/fakedom";

/** E26: the empty „Springen“ field shows the last five places, as „Verlauf“ in JW Library. */
function nav(places: { label: string; page: boolean; steps: number }[]) {
  const went: number[] = [];
  const host: ReaderNavHost = {
    win: () => ({ setTimeout: (fn: () => void) => (fn(), 0), clearTimeout: () => {} }) as never,
    goBack: () => {},
    showHistory: () => {},
    showHistoryBelow: () => {},
    stepChapter: () => {},
    openBookPicker: () => {},
    openShortcuts: () => {},
    currentBook: () => BIBLE_BOOKS[0],
    gotoRef: () => {},
    closeOmnibox: () => {},
    recentPlaces: (limit) => places.slice(0, limit),
    goBackSteps: (steps) => went.push(steps),
  };
  const bar = new El();
  const parts = drawReaderNav(bar as never, host);
  const input = parts.omnibox as unknown as El;
  const all = (e: El, cls: string): El[] => [...(e.cls.split(/\s+/).includes(cls) ? [e] : []), ...e.children.flatMap((c) => all(c, cls))];
  const list = () => all(bar, "bsc-omni-recent")[0];
  const options = () => all(bar, "bsc-omni-recent-item");
  const key = (k: string) => input.fire("keydown", { key: k, preventDefault() {}, stopPropagation() {} });
  return { input, list, options, key, went };
}

const PLACES = Array.from({ length: 7 }, (_, i) => ({ label: `Johannes ${i + 1}`, page: false, steps: i + 1 }));

describe("„Springen“ — recent places (E26)", () => {
  it("shows the last five places when the empty field gets the focus", () => {
    const n = nav(PLACES);
    expect(n.list().hasClass("is-hidden")).toBe(true);
    n.input.fire("focus");
    expect(n.list().hasClass("is-hidden")).toBe(false);
    expect(n.options().map((o) => o.children.map((c) => c.text).join(""))).toEqual(["Johannes 1", "Johannes 2", "Johannes 3", "Johannes 4", "Johannes 5"]);
    expect(n.input.getAttribute("aria-expanded")).toBe("true");
  });

  it("chooses with the arrow keys and Enter", () => {
    const n = nav(PLACES);
    n.input.fire("focus");
    n.key("ArrowDown");
    n.key("ArrowDown");
    expect(n.input.getAttribute("aria-activedescendant")).toBe(n.options()[1].getAttribute("id"));
    n.key("ArrowUp");
    n.key("ArrowDown");
    n.key("Enter");
    expect(n.went).toEqual([2]);
    expect(n.list().hasClass("is-hidden")).toBe(true);
  });

  it("goes there on a click", () => {
    const n = nav(PLACES);
    n.input.fire("focus");
    n.options()[3].fire("click", { preventDefault() {}, stopPropagation() {} });
    expect(n.went).toEqual([4]);
  });

  it("hides the list as soon as one types", () => {
    const n = nav(PLACES);
    n.input.fire("focus");
    n.input.value = "Ps";
    n.input.fire("input");
    expect(n.list().hasClass("is-hidden")).toBe(true);
  });

  it("shows nothing without a history", () => {
    const n = nav([]);
    n.input.fire("focus");
    expect(n.list().hasClass("is-hidden")).toBe(true);
  });
});
