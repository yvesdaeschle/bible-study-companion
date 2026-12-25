import { describe, it, expect } from "vitest";
import { listenForSwipe } from "../../src/views/swipeGesture";
import { El } from "../__tests__/support/fakedom";

/**
 * Turning pages with a thumb, wired to an element, without a reader.
 *
 * `tests/core/swipe.test.ts` covers the reading of the gesture and
 * `swipe.reader.test.ts` the view around it; this is the wiring in between.
 */

const touch = (x: number, y: number) => ({ clientX: x, clientY: y });

function make(opts: { blocked?: boolean } = {}) {
  const el = new El();
  const listeners: { type: string; options?: unknown; callback: (event: any) => void }[] = [];
  const turned: string[] = [];
  listenForSwipe({
    el: el as unknown as HTMLElement,
    listen: (_target, type, callback, options) => listeners.push({ type, options, callback }),
    windowWidth: () => 400,
    blocked: () => opts.blocked ?? false,
    onSwipe: (direction) => turned.push(direction),
  });
  const fire = (type: string, event: Record<string, unknown>) =>
    listeners.filter((l) => l.type === type).forEach((l) => l.callback(event));
  const swipe = (from: [number, number], to: [number, number]) => {
    fire("touchstart", { touches: [touch(...from)], stopPropagation: () => {} });
    fire("touchend", { changedTouches: [touch(...to)] });
  };
  return { listeners, turned, fire, swipe };
}

describe("listenForSwipe", () => {
  it("listens passively: the gesture is read, never cancelled", () => {
    const { listeners } = make();
    expect(listeners.map((l) => l.type).sort()).toEqual(["touchcancel", "touchend", "touchmove", "touchstart"]);
    for (const l of listeners) expect(l.options).toEqual({ passive: true });
  });

  it("aborts the swipe candidate after vertical scroll drift", () => {
    const { fire, turned } = make();
    fire("touchstart", { touches: [touch(300, 200)], stopPropagation: () => {} });
    fire("touchmove", { touches: [touch(280, 260)] });
    fire("touchend", { changedTouches: [touch(150, 205)] });
    expect(turned).toEqual([]);
  });

  it("reports forward for a quick move to the left and back for one to the right", () => {
    const { swipe, turned } = make();
    swipe([300, 200], [150, 205]);
    swipe([100, 200], [250, 205]);
    expect(turned).toEqual(["forward", "back"]);
  });

  it("reports nothing for a slow drag, a short move or a diagonal one", () => {
    const { swipe, turned } = make();
    swipe([300, 200], [290, 200]);
    swipe([300, 200], [150, 320]);
    expect(turned).toEqual([]);
  });

  it("keeps a touch in the text from Obsidian's sidebar swipe, but not one at the edge", () => {
    // Obsidian's mobile workspace pulls out a sidebar on any horizontal swipe
    // below it; in the emulated phone a page turn opened the backlinks too.
    const { fire } = make();
    let stopped = 0;
    const event = (x: number) => ({ touches: [touch(x, 200)], stopPropagation: () => stopped++ });
    fire("touchstart", event(200));
    expect(stopped).toBe(1);
    fire("touchstart", event(10));
    fire("touchstart", { touches: [touch(200, 200), touch(250, 200)], stopPropagation: () => stopped++ });
    expect(stopped).toBe(1);
  });

  it("leaves a gesture that starts at the screen edge to Obsidian", () => {
    const { swipe, turned } = make();
    swipe([10, 200], [160, 200]);
    expect(turned).toEqual([]);
  });

  it("ignores a gesture with more than one finger", () => {
    const { fire, turned } = make();
    fire("touchstart", { touches: [touch(300, 200), touch(320, 200)] });
    fire("touchend", { changedTouches: [touch(150, 200)] });
    expect(turned).toEqual([]);
  });

  it("reports nothing while a selection or a menu is open", () => {
    const { swipe, turned } = make({ blocked: true });
    swipe([300, 200], [150, 205]);
    expect(turned).toEqual([]);
  });

  it("forgets a gesture that was cancelled", () => {
    const { fire, turned } = make();
    fire("touchstart", { touches: [touch(300, 200)], stopPropagation: () => {} });
    fire("touchcancel", {});
    fire("touchend", { changedTouches: [touch(150, 205)] });
    expect(turned).toEqual([]);
  });
});
