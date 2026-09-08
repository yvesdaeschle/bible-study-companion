import { describe, it, expect, afterEach } from "vitest";
import { showPopover, hidePopover, isPopoverOpen, type PopoverEntry } from "./Popover";
import { El } from "../__tests__/support/fakedom";

/**
 * Das Kontextmenü hängt nicht an der Ansicht, sondern am Dokument — es muss
 * über den Verstext hinausragen können.
 *
 * Genau deshalb war „am Dokument“ zu ungenau. Obsidian lässt sich in ein
 * eigenes Fenster ausklappen; hing das Menü fest an `document.body`, erschien
 * es im Hauptfenster, während im ausgeklappten geklickt wurde — und die
 * Koordinaten stammten ohnehin aus jenem anderen Fenster.
 */

function fensterMitDokument() {
  const body = new El("body");
  const fenster = {
    setTimeout: (fn: () => void, ms?: number) => setTimeout(fn, ms) as unknown as number,
    clearTimeout: (id: number) => clearTimeout(id as unknown as NodeJS.Timeout),
    innerWidth: 1200,
    addEventListener() {},
    removeEventListener() {},
  };
  const dokument = {
    body,
    defaultView: fenster,
    addEventListener() {},
    removeEventListener() {},
  };
  return { body, dokument: dokument as unknown as Document };
}

const anker = { top: 100, bottom: 120, left: 50, width: 40, height: 20 } as DOMRect;

function menue(gedrueckt: string[]): PopoverEntry[] {
  return [
    { kind: "colors", run: (farbe) => gedrueckt.push(farbe) },
    { kind: "divider" },
    { kind: "icon", icon: "copy", label: "Kopieren", run: () => gedrueckt.push("kopieren") },
  ];
}

const leisten = (body: El) => body.children.filter((k) => k.cls.includes("bsc-popover"));

afterEach(() => hidePopover());

describe("showPopover", () => {
  it("hängt das Menü in das Dokument, aus dem der Anker stammt", () => {
    const haupt = fensterMitDokument();
    const ausgeklappt = fensterMitDokument();

    showPopover(menue([]), anker, ausgeklappt.dokument);

    expect(leisten(ausgeklappt.body), "im ausgeklappten Fenster").toHaveLength(1);
    expect(leisten(haupt.body), "nicht im Hauptfenster").toHaveLength(0);
  });

  it("schliesst das vorige Menü, auch wenn es in einem anderen Fenster stand", () => {
    const eins = fensterMitDokument();
    const zwei = fensterMitDokument();

    showPopover(menue([]), anker, eins.dokument);
    showPopover(menue([]), anker, zwei.dokument);

    expect(leisten(eins.body)).toHaveLength(0);
    expect(leisten(zwei.body)).toHaveLength(1);
    expect(isPopoverOpen()).toBe(true);
  });

  it("räumt sich beim Schliessen restlos ab", () => {
    const w = fensterMitDokument();
    showPopover(menue([]), anker, w.dokument);
    hidePopover();

    expect(leisten(w.body)).toHaveLength(0);
    expect(isPopoverOpen()).toBe(false);
  });

  it("baut sechs Farbpunkte, einen Trenner und die Knöpfe", () => {
    const w = fensterMitDokument();
    showPopover(menue([]), anker, w.dokument);
    const leiste = leisten(w.body)[0];

    expect(leiste.children.filter((k) => k.cls.includes("bsc-popover-dot"))).toHaveLength(6);
    expect(leiste.children.filter((k) => k.cls.includes("bsc-popover-divider"))).toHaveLength(1);
    expect(leiste.children.filter((k) => k.cls.includes("bsc-popover-btn"))).toHaveLength(1);
  });

  it("reicht die gewählte Farbe an den Aufrufer weiter", () => {
    const gedrueckt: string[] = [];
    const w = fensterMitDokument();
    showPopover(menue(gedrueckt), anker, w.dokument);
    const leiste = leisten(w.body)[0];

    const punkte = leiste.children.filter((k) => k.cls.includes("bsc-popover-dot"));
    (punkte[2].onclick as (e: { stopPropagation(): void }) => void)({ stopPropagation() {} });

    expect(gedrueckt).toEqual(["blau"]);
  });
});
