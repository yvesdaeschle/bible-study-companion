import { describe, it, expect, beforeEach } from "vitest";
import { openExternal } from "../../src/render/scriptureCard";

/**
 * The jump to the outside — JW Library and wol.jw.org.
 *
 * Opening goes through the window the card sits in, not through the global
 * `window` (`BibleReaderView.win`, `contentEl.ownerDocument.defaultView`).
 *
 * In Electron, and for schemes like `jwlibrary://`, `window.open` returns
 * `null` by default, because no DOM window is opened — the request is passed
 * on to the operating system. A return value of `null` must therefore not
 * raise an error; only exceptions are reported.
 */

const notices = () => ((globalThis as any).__notices ?? []) as string[];

describe("oeffneExtern", () => {
  beforeEach(() => { (globalThis as any).__notices = []; });

  it("öffnet im übergebenen Fenster, nicht im globalen", () => {
    const opened: string[] = [];
    const win = { open: (u: string) => { opened.push(u); return null; } } as unknown as Window;

    openExternal(win, "jwlibrary:///finder?bible=01049014&wtlocale=X");

    expect(opened).toEqual(["jwlibrary:///finder?bible=01049014&wtlocale=X"]);
    expect(notices()).toEqual([]);
  });

  it("meldet keinen Fehler, wenn open wie in Electron/Browser für Protokolle null liefert", () => {
    const win = { open: () => null } as unknown as Window;

    openExternal(win, "jwlibrary:///finder?bible=01049014");

    expect(notices()).toEqual([]);
  });

  it("meldet es, wenn open wirft", () => {
    const win = {
      open: () => {
        throw new Error("blockiert");
      },
    } as unknown as Window;

    openExternal(win, "https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/49");

    expect(notices().join(" ")).toContain("wol.jw.org");
  });
});
