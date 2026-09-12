import { describe, it, expect, beforeEach } from "vitest";
import { openExternal } from "../../src/render/scriptureCard";

/**
 * Der Sprung nach draussen — JW Library und wol.jw.org.
 *
 * Geöffnet wird über das Fenster, in dem die Karte steht, nicht über das
 * globale `window` (`BibleReaderView.win`, `contentEl.ownerDocument.defaultView`).
 *
 * `window.open` liefert in Electron und bei Schemata wie `jwlibrary://`
 * standardmäßig `null` zurück, weil kein DOM-Fenster geöffnet, sondern die
 * Anfrage an das Betriebssystem weitergereicht wird. Ein Rückgabewert from `null`
 * darf daher keine Fehlermeldung auslösen; nur Ausnahmen (Exceptions) werden gemeldet.
 */

const notices = () => ((globalThis as any).__notices ?? []) as string[];

describe("oeffneExtern", () => {
  beforeEach(() => { (globalThis as any).__notices = []; });

  it("öffnet im übergebenen Fenster, nicht im globalen", () => {
    const geoeffnet: string[] = [];
    const win = { open: (u: string) => { geoeffnet.push(u); return null; } } as unknown as Window;

    openExternal(win, "jwlibrary:///finder?bible=01049014&wtlocale=X");

    expect(geoeffnet).toEqual(["jwlibrary:///finder?bible=01049014&wtlocale=X"]);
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
