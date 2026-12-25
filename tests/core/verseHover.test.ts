import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HOVER_RELEASE_MS, VerseHover } from "../../src/core/verseHover";

describe("VerseHover", () => {
  let calls: string[];
  let hover: VerseHover;

  beforeEach(() => {
    vi.useFakeTimers();
    calls = [];
    hover = new VerseHover({
      set: (verse, on) => calls.push(`${verse}:${on ? "on" : "off"}`),
      schedule: (fn, ms) => setTimeout(fn, ms),
      cancel: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    });
  });

  afterEach(() => vi.useRealTimers());

  it("lights a verse at once when the pointer enters it", () => {
    hover.enter(3);
    expect(calls).toEqual(["3:on"]);
  });

  it("does not light a verse twice when the pointer enters several parts of it", () => {
    hover.enter(3);
    hover.leave(3);
    hover.enter(3);
    expect(calls).toEqual(["3:on"]);
  });

  it("keeps the verse lit while the pointer crosses the gap to another part of it", () => {
    hover.enter(3);
    hover.leave(3);
    vi.advanceTimersByTime(HOVER_RELEASE_MS - 1);
    hover.enter(3);
    vi.advanceTimersByTime(HOVER_RELEASE_MS * 5);
    expect(calls).toEqual(["3:on"]);
  });

  it("releases the verse once, after the delay, when the pointer stays away", () => {
    hover.enter(3);
    hover.leave(3);
    vi.advanceTimersByTime(HOVER_RELEASE_MS - 1);
    expect(calls).toEqual(["3:on"]);
    vi.advanceTimersByTime(1);
    expect(calls).toEqual(["3:on", "3:off"]);
    vi.advanceTimersByTime(HOVER_RELEASE_MS * 5);
    expect(calls).toEqual(["3:on", "3:off"]);
  });

  it("lights the verse again after it was released", () => {
    hover.enter(3);
    hover.leave(3);
    vi.advanceTimersByTime(HOVER_RELEASE_MS);
    hover.enter(3);
    expect(calls).toEqual(["3:on", "3:off", "3:on"]);
  });

  it("releases the first verse at once and lights the new one when the pointer moves to another verse", () => {
    hover.enter(3);
    hover.leave(3);
    hover.enter(4);
    expect(calls).toEqual(["3:on", "3:off", "4:on"]);
    vi.advanceTimersByTime(HOVER_RELEASE_MS * 5);
    expect(calls).toEqual(["3:on", "3:off", "4:on"]);
  });

  it("switches at once even when the new verse is entered before the old one is left", () => {
    hover.enter(3);
    hover.enter(4);
    hover.leave(3);
    vi.advanceTimersByTime(HOVER_RELEASE_MS * 5);
    expect(calls).toEqual(["3:on", "3:off", "4:on"]);
  });

  it("ignores a leave from a verse that is not lit", () => {
    hover.enter(3);
    hover.leave(9);
    vi.advanceTimersByTime(HOVER_RELEASE_MS * 5);
    expect(calls).toEqual(["3:on"]);
  });

  it("runs no callback after dispose, even with a release pending", () => {
    hover.enter(3);
    hover.leave(3);
    hover.dispose();
    vi.advanceTimersByTime(HOVER_RELEASE_MS * 5);
    expect(calls).toEqual(["3:on"]);
  });

  it("starts clean after dispose", () => {
    hover.enter(3);
    hover.dispose();
    hover.enter(3);
    expect(calls).toEqual(["3:on", "3:on"]);
  });
});
