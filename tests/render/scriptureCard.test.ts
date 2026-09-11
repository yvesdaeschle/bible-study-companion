import { describe, it, expect, beforeEach } from "vitest";
import { oeffneExtern } from "../../src/render/scriptureCard";

/**
 * Der Sprung nach draussen — JW Library und wol.jw.org.
 *
 * Geöffnet wird über das Fenster, in dem die Karte steht, nicht über das
 * globale `window` (`BibleReaderView.fenster`, `contentEl.ownerDocument.defaultView`).
 *
 * `window.open` liefert in Electron und bei Schemata wie `jwlibrary://`
 * standardmäßig `null` zurück, weil kein DOM-Fenster geöffnet, sondern die
 * Anfrage an das Betriebssystem weitergereicht wird. Ein Rückgabewert von `null`
 * darf daher keine Fehlermeldung auslösen; nur Ausnahmen (Exceptions) werden gemeldet.
 */

const meldungen = () => ((globalThis as any).__notices ?? []) as string[];

describe("oeffneExtern", () => {
  beforeEach(() => { (globalThis as any).__notices = []; });

  it("öffnet im übergebenen Fenster, nicht im globalen", () => {
    const geoeffnet: string[] = [];
    const fenster = { open: (u: string) => { geoeffnet.push(u); return null; } } as unknown as Window;

    oeffneExtern(fenster, "jwlibrary:///finder?bible=01049014&wtlocale=X");

    expect(geoeffnet).toEqual(["jwlibrary:///finder?bible=01049014&wtlocale=X"]);
    expect(meldungen()).toEqual([]);
  });

  it("meldet keinen Fehler, wenn open wie in Electron/Browser für Protokolle null liefert", () => {
    const fenster = { open: () => null } as unknown as Window;

    oeffneExtern(fenster, "jwlibrary:///finder?bible=01049014");

    expect(meldungen()).toEqual([]);
  });

  it("meldet es, wenn open wirft", () => {
    const fenster = {
      open: () => {
        throw new Error("blockiert");
      },
    } as unknown as Window;

    oeffneExtern(fenster, "https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/49");

    expect(meldungen().join(" ")).toContain("wol.jw.org");
  });
});
