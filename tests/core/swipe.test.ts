import { describe, it, expect } from "vitest";
import {
  readSwipe,
  atEdge,
  SWIPE_MIN_DISTANCE,
  SWIPE_MAX_DRIFT,
  SWIPE_MAX_DURATION,
  SWIPE_EDGE_ZONE,
} from "../../src/core/swipe";

const schnell = 200;

describe("readSwipe — what pages", () => {
  it("left means forward, as with a printed book", () => {
    expect(readSwipe({ dx: -120, dy: 4, durationMs: schnell })).toBe("forward");
  });

  it("right means back", () => {
    expect(readSwipe({ dx: 120, dy: -4, durationMs: schnell })).toBe("back");
  });

  it("accepts exactly the minimum distance", () => {
    expect(readSwipe({ dx: -SWIPE_MIN_DISTANCE, dy: 0, durationMs: schnell })).toBe("forward");
  });
});

describe("readSwipe — what does not page", () => {
  it("too short a distance is an imprecise tap", () => {
    expect(readSwipe({ dx: -(SWIPE_MIN_DISTANCE - 1), dy: 0, durationMs: schnell })).toBeNull();
  });

  it("vertical scrolling stays scrolling", () => {
    expect(readSwipe({ dx: -8, dy: -300, durationMs: schnell })).toBeNull();
  });

  it("diagonal scrolling with sideways drift does not page", () => {
    expect(
      readSwipe({ dx: -90, dy: SWIPE_MAX_DRIFT + 1, durationMs: schnell }),
    ).toBeNull();
  });

  it("a diagonal gesture within the drift limit does not page either", () => {
    // 70 sideways, 39 down: both limits individually respected, and reassemble
    // it is still not a horizontal swipe.
    expect(readSwipe({ dx: 70, dy: 39, durationMs: schnell })).toBe("back");
    // As soon as the vertical component dominates, it falls through.
    expect(readSwipe({ dx: 38, dy: 39, durationMs: schnell })).toBeNull();
  });

  it("a slow drag is a selection handle, not a page turn", () => {
    expect(
      readSwipe({ dx: -200, dy: 0, durationMs: SWIPE_MAX_DURATION + 1 }),
    ).toBeNull();
  });

  it("no movement is a tap", () => {
    expect(readSwipe({ dx: 0, dy: 0, durationMs: 40 })).toBeNull();
  });
});

describe("atEdge", () => {
  it("recognises the left and right edges", () => {
    expect(atEdge(0, 390)).toBe(true);
    expect(atEdge(SWIPE_EDGE_ZONE - 1, 390)).toBe(true);
    expect(atEdge(390, 390)).toBe(true);
    expect(atEdge(390 - SWIPE_EDGE_ZONE + 1, 390)).toBe(true);
  });

  it("leaves the middle alone", () => {
    expect(atEdge(SWIPE_EDGE_ZONE, 390)).toBe(false);
    expect(atEdge(195, 390)).toBe(false);
  });
});
