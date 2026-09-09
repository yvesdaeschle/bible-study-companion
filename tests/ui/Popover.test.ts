import { describe, it, expect, afterEach } from "vitest";
import { showPopover, hidePopover, isPopoverOpen, type PopoverEntry } from "../../src/ui/Popover";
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
  // Angemeldete Zuhörer merken: woran das Menü hängt, ist eine Entscheidung.
  const zuhoerer: { typ: string; fn: (e: unknown) => void }[] = [];
  const dokument = {
    body,
    defaultView: fenster,
    addEventListener(typ: string, fn: (e: unknown) => void) {
      zuhoerer.push({ typ, fn });
    },
    removeEventListener(typ: string, fn: (e: unknown) => void) {
      const i = zuhoerer.findIndex((z) => z.typ === typ && z.fn === fn);
      if (i >= 0) zuhoerer.splice(i, 1);
    },
  };
  return { body, zuhoerer, dokument: dokument as unknown as Document };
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


/*
 * Womit sich das Menü wieder schliesst.
 *
 * Angemeldet war nur `mousedown`. Auf dem Telefon kommt der Tipp als
 * Berührung, und ein Mausereignis daraus erreicht die Seite erst spät oder
 * gar nicht — das Menü wäre stehen geblieben, während daneben schon etwas
 * anderes passiert.
 */
describe("Popover — Schliessen mit dem Finger", () => {
  it("hört auf mousedown und auf touchstart", async () => {
    const { body, zuhoerer, dokument } = fensterMitDokument();
    showPopover(menue([]), anker, dokument);
    // Die Zuhörer werden erst im nächsten Zyklus angemeldet, damit der Klick,
    // der das Menü geöffnet hat, es nicht sofort wieder schliesst.
    await new Promise((r) => setTimeout(r, 5));

    const typen = zuhoerer.map((z) => z.typ);
    expect(typen).toContain("mousedown");
    expect(typen).toContain("touchstart");
    expect(leisten(body)).toHaveLength(1);
  });

  it("schliesst bei einer Berührung ausserhalb", async () => {
    const { body, zuhoerer, dokument } = fensterMitDokument();
    showPopover(menue([]), anker, dokument);
    await new Promise((r) => setTimeout(r, 5));

    const beruehrung = zuhoerer.find((z) => z.typ === "touchstart")!;
    beruehrung.fn({ target: new El("div") });

    expect(isPopoverOpen()).toBe(false);
    expect(leisten(body)).toHaveLength(0);
  });

  it("bleibt stehen, wenn die Berührung das Menü selbst trifft", async () => {
    const { body, zuhoerer, dokument } = fensterMitDokument();
    showPopover(menue([]), anker, dokument);
    await new Promise((r) => setTimeout(r, 5));

    const beruehrung = zuhoerer.find((z) => z.typ === "touchstart")!;
    beruehrung.fn({ target: leisten(body)[0].children[0] });

    expect(isPopoverOpen(), "sonst ginge kein Knopf mehr zu treffen").toBe(true);
  });

  it("meldet beim Schliessen alles wieder ab", async () => {
    const { dokument, zuhoerer } = fensterMitDokument();
    showPopover(menue([]), anker, dokument);
    await new Promise((r) => setTimeout(r, 5));
    expect(zuhoerer.length).toBeGreaterThan(0);

    hidePopover();
    expect(zuhoerer.map((z) => z.typ)).toEqual([]);
  });
});
