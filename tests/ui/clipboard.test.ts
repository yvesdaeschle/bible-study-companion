import { afterEach, describe, expect, it, vi } from "vitest";
import { copyWithNotice } from "../../src/ui/clipboard";

/** „Kopiert“ only once the text is on the clipboard — the study pane once said it either way. */
const notices = () => ((globalThis as any).__notices ?? []) as string[];

describe("copyWithNotice", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    (globalThis as any).__notices = [];
  });

  it("reports success after the text is written", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    await copyWithNotice("Joh 3:16", "Kopiert: Joh 3:16");
    expect(writeText).toHaveBeenCalledWith("Joh 3:16");
    expect(notices()).toEqual(["Kopiert: Joh 3:16"]);
  });

  it("says that nothing was copied when writing fails", async () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: async () => { throw new Error("verweigert"); } } });
    await copyWithNotice("Joh 3:16", "Kopiert: Joh 3:16");
    expect(notices()).toHaveLength(1);
    expect(notices()[0]).toMatch(/^Der Text wurde nicht in die Zwischenablage kopiert\.\nGrund: verweigert/);
  });

  it("says so too when there is no clipboard at all", async () => {
    vi.stubGlobal("navigator", {});
    await copyWithNotice("Joh 3:16", "Kopiert: Joh 3:16");
    expect(notices()[0]).toMatch(/^Der Text wurde nicht in die Zwischenablage kopiert\./);
  });
});
