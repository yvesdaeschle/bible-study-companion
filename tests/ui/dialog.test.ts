import { describe, expect, it, vi } from "vitest";
import { ConfirmModal } from "../../src/modals/ConfirmModal";
import { El } from "../__tests__/support/fakedom";

/** Critique 5.12: Obsidian's modal carries no role; ours name themselves. */
describe("ConfirmModal as a dialog", () => {
  it("is named by its title and described by its text", () => {
    const modal = new ConfirmModal({} as never, { title: "Notiz löschen?", text: "„X“ wird gelöscht.", confirmText: "Löschen" }, () => {});
    modal.open();
    const el = (modal as unknown as { modalEl: El; contentEl: El }).modalEl;
    const content = (modal as unknown as { contentEl: El }).contentEl;
    expect(el.getAttribute("role")).toBe("dialog");
    expect(el.getAttribute("aria-modal")).toBe("true");
    const title = content.children.find((c) => c.cls.includes("bsc-confirm-title"))!;
    const text = content.children.find((c) => c.cls.includes("bsc-confirm-text"))!;
    expect(el.getAttribute("aria-labelledby")).toBe(title.getAttribute("id"));
    expect(el.getAttribute("aria-describedby")).toBe(text.getAttribute("id"));
    modal.close();
  });
});

/** E20: a prompt that takes something away opens on the safe button; Enter cancels. */
describe("ConfirmModal focus", () => {
  function focusedButton(danger: boolean): string | undefined {
    vi.useFakeTimers();
    (globalThis as any).__settings = [];
    const modal = new ConfirmModal({} as never, { title: "Notiz löschen?", text: "„X“ wird gelöscht.", confirmText: "Löschen", danger }, () => {});
    let focused: string | undefined;
    modal.open();
    for (const setting of (globalThis as any).__settings) {
      for (const button of setting.buttons) button.buttonEl.focus = () => { focused = button.text; };
    }
    vi.runAllTimers();
    vi.useRealTimers();
    modal.close();
    return focused;
  }

  it("focuses „Abbrechen“ when the step deletes or discards", () => {
    expect(focusedButton(true)).toBe("Abbrechen");
  });

  it("focuses the confirming button for a harmless step", () => {
    expect(focusedButton(false)).toBe("Löschen");
  });
});
