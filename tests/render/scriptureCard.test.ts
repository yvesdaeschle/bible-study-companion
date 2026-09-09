import { describe, it, expect, beforeEach } from "vitest";
import { oeffneExtern } from "../../src/render/scriptureCard";

/**
 * Der Sprung nach draussen — JW Library und wol.jw.org.
 *
 * Zwei Dinge standen hier schief. Geöffnet wurde über das globale `window`,
 * obwohl der Rest des Projekts über ausgeklappte Fenster sorgfältig ist
 * (`BibleReaderView.fenster`, `contentEl.ownerDocument.defaultView`). Und der
 * Fehlerfall hing an einem `catch`, den es nie gab: `window.open` wirft bei
 * einem unbekannten Schema wie `jwlibrary://` nicht, sondern liefert `null`.
 * Ein fehlgeschlagener Sprung in die JW Library blieb dadurch stumm.
 */

const meldungen = () => ((globalThis as any).__notices ?? []) as string[];

describe("oeffneExtern", () => {
  beforeEach(() => { (globalThis as any).__notices = []; });

  it("öffnet im übergebenen Fenster, nicht im globalen", () => {
    const geoeffnet: string[] = [];
    const fenster = { open: (u: string) => { geoeffnet.push(u); return {}; } } as unknown as Window;

    oeffneExtern(fenster, "jwlibrary:///finder?bible=01049014&wtlocale=X");

    expect(geoeffnet).toEqual(["jwlibrary:///finder?bible=01049014&wtlocale=X"]);
    expect(meldungen()).toEqual([]);
  });

  it("meldet es, wenn nichts aufgeht — auch ohne Ausnahme", () => {
    const fenster = { open: () => null } as unknown as Window;

    oeffneExtern(fenster, "jwlibrary:///finder?bible=01049014");

    expect(meldungen().join(" ")).toContain("Konnte nicht geöffnet werden");
  });

  it("meldet es auch, wenn open wirft", () => {
    const fenster = {
      open: () => {
        throw new Error("blockiert");
      },
    } as unknown as Window;

    oeffneExtern(fenster, "https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/49");

    expect(meldungen().join(" ")).toContain("wol.jw.org");
  });
});
