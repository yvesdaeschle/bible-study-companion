import { describe, expect, it } from "vitest";
import { dispatchReaderKey, type ReaderKeyHost } from "../../src/views/readerKeys";

/**
 * Enter belongs to the focused control. Found in critique 5.1: with a verse
 * active, Enter on the chapter title (or an arrow, or the keyboard button)
 * opened the verse menu, and the control itself never ran.
 */
function host() {
  const calls: string[] = [];
  const h: ReaderKeyHost = {
    activeVerse: () => 16,
    busy: () => false,
    dialogOpen: () => false,
    isTab: () => false,
    keepsArrowDown: () => false,
    isOmnibox: () => false,
    focusOmnibox: () => calls.push("omnibox"),
    closeOmnibox: () => calls.push("close"),
    openShortcuts: () => calls.push("shortcuts"),
    stepVerse: () => calls.push("step"),
    stepChapter: () => calls.push("chapter"),
    clearActiveVerse: () => calls.push("clear"),
    copyCitation: () => calls.push("copy"),
    openVerseMenu: () => calls.push("menu"),
    learned: () => {},
  };
  return { h, calls };
}

const key = (k: string, target: object): KeyboardEvent => {
  const event = {
    key: k, code: k, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, defaultPrevented: false, target,
    preventDefault() { event.defaultPrevented = true; },
  };
  return event as unknown as KeyboardEvent;
};

describe("reader keys — Enter on a focused control", () => {
  it("leaves Enter to a button: no verse menu, no preventDefault", () => {
    const { h, calls } = host();
    const button = { tagName: "BUTTON", getAttribute: () => null };
    const event = key("Enter", button);
    expect(dispatchReaderKey(h, event)).toBe(false);
    expect(calls).toEqual([]);
    expect(event.defaultPrevented).toBe(false);
  });

  it("still opens the active verse's menu with Enter from the text", () => {
    const { h, calls } = host();
    const verse = { tagName: "SPAN", getAttribute: () => null };
    expect(dispatchReaderKey(h, key("Enter", verse))).toBe(true);
    expect(calls).toEqual(["menu"]);
  });
});
