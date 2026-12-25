import { afterEach, describe, expect, it, vi } from "vitest";
import { announce, removeAnnouncers } from "../../src/ui/announce";

/** A document just big enough for the status element. */
function fakeDocument() {
  const appended: any[] = [];
  const doc: any = {
    body: { appendChild: (el: any) => { appended.push(el); el.isConnected = true; } },
    defaultView: { setTimeout: (fn: () => void) => fn() },
    createElement: () => {
      const attrs: Record<string, string> = {};
      return { className: "", textContent: "", isConnected: false, setAttribute: (k: string, v: string) => (attrs[k] = v), attrs, remove() { this.isConnected = false; } };
    },
  };
  return { doc, appended };
}

afterEach(() => {
  removeAnnouncers();
  delete (globalThis as any).activeDocument;
  vi.restoreAllMocks();
});

describe("announce — status for a screen reader (critique 5.5)", () => {
  it("puts the text into one polite status element per window", () => {
    const { doc, appended } = fakeDocument();
    (globalThis as any).activeDocument = doc;
    announce("Gespeichert: Joh 3-16");
    announce("Gespeichert: Joh 3-17");
    expect(appended).toHaveLength(1);
    expect(appended[0].attrs).toEqual({ role: "status", "aria-live": "polite" });
    expect(appended[0].className).toBe("bsc-sr-only");
    expect(appended[0].textContent).toBe("Gespeichert: Joh 3-17");
  });

  it("takes the element out again when the plugin unloads", () => {
    const { doc, appended } = fakeDocument();
    (globalThis as any).activeDocument = doc;
    announce("x");
    removeAnnouncers();
    expect(appended[0].isConnected).toBe(false);
  });
});
