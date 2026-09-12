import { describe, it, expect, afterEach } from "vitest";
import { BibleReaderView } from "../../src/views/BibleReaderView";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { mergeSettings } from "../../src/core/settings";
import { fakeFenster } from "../__tests__/support/fakedom";
import { TFile } from "obsidian";

/**
 * Blättern mit dem Daumen.
 *
 * Die reine Deutung der Geste steht in `tests/core/swipe.test.ts`. Hier geht
 * es um das, was nur die Ansicht wissen kann: wann eine Geste *nicht* gilt.
 */

const MOSE = BIBLE_BOOKS[0];        // 1. Mose, 50 Kapitel
const OFFENBARUNG = BIBLE_BOOKS[65]; // Offenbarung, 22 Kapitel

const app: any = {
  vault: {
    on: () => ({}),
    getAbstractFileByPath: (p: string) => {
      const f = new TFile();
      f.path = p;
      return f;
    },
    cachedRead: () => Promise.resolve("# X\n\n***\n\n###### 1\nEin Vers.\n"),
  },
  metadataCache: { getFirstLinkpathDest: () => null },
  workspace: { requestSaveLayout: () => {} },
};

const indexer: any = {
  countFor: () => 0,
  notesFor: () => [],
  mentionsFor: () => [],
  onUpdate: () => () => {},
};
const medien: any = { forVerse: () => [], loeseAuf: () => null };

function beruehrung(x: number, y: number) {
  return { clientX: x, clientY: y };
}

async function baueAnsicht() {
  const leaf: any = { app };
  const view = new BibleReaderView(
    leaf,
    () => mergeSettings(undefined),
    indexer,
    medien,
    async () => {},
  );
  (view as any).app = app;
  await view.onOpen();
  return view;
}

/** Spielt eine vollständige Wischgeste ab. */
async function wische(
  view: BibleReaderView,
  von: { x: number; y: number },
  bis: { x: number; y: number },
) {
  const v = view as any;
  v.feuereDomEreignis("touchstart", { touches: [beruehrung(von.x, von.y)] });
  v.feuereDomEreignis("touchend", { changedTouches: [beruehrung(bis.x, bis.y)] });
  // gotoPosition ist asynchron.
  await new Promise((r) => setTimeout(r, 0));
}

const urspruenglicheAuswahl = fakeFenster.getSelection;
afterEach(() => {
  fakeFenster.getSelection = urspruenglicheAuswahl;
});

describe("BibleReaderView — Wischgesten", () => {
  it("meldet touchstart, touchend und touchcancel an", async () => {
    const view = await baueAnsicht();
    const typen = ((view as any).domEreignisse as { typ: string }[]).map((e) => e.typ);
    expect(typen).toContain("touchstart");
    expect(typen).toContain("touchend");
    // Ohne touchcancel bliebe nach einem Anruf mitten in der Geste ein
    // angefangener Wisch stehen und die nächste Berührung blätterte.
    expect(typen).toContain("touchcancel");
  });

  it("nach links blättert vorwärts", async () => {
    const view = await baueAnsicht();
    await view.gotoPosition(MOSE, 5, null);
    await wische(view, { x: 300, y: 400 }, { x: 160, y: 404 });
    expect((view as any).chapter).toBe(6);
  });

  it("nach rechts blättert zurück", async () => {
    const view = await baueAnsicht();
    await view.gotoPosition(MOSE, 5, null);
    await wische(view, { x: 160, y: 400 }, { x: 300, y: 396 });
    expect((view as any).chapter).toBe(4);
  });

  it("blättert über die Buchgrenze hinweg", async () => {
    const view = await baueAnsicht();
    await view.gotoPosition(MOSE, 50, null);
    await wische(view, { x: 300, y: 400 }, { x: 160, y: 400 });
    expect((view as any).book.number).toBe(2);
    expect((view as any).chapter).toBe(1);
  });

  it("bleibt am Ende der Bibel stehen", async () => {
    const view = await baueAnsicht();
    await view.gotoPosition(OFFENBARUNG, 22, null);
    await wische(view, { x: 300, y: 400 }, { x: 160, y: 400 });
    expect((view as any).book.number).toBe(66);
    expect((view as any).chapter).toBe(22);
  });

  it("blättert nicht, wenn die Geste am Bildschirmrand beginnt", async () => {
    // Dort zieht Obsidian seine Seitenleiste auf.
    const view = await baueAnsicht();
    await view.gotoPosition(MOSE, 5, null);
    await wische(view, { x: 6, y: 400 }, { x: 200, y: 400 });
    expect((view as any).chapter).toBe(5);
  });

  it("blättert nicht, während Text markiert ist", async () => {
    const view = await baueAnsicht();
    await view.gotoPosition(MOSE, 5, null);
    fakeFenster.getSelection = () => ({
      isCollapsed: false,
      toString: () => "ein Esel",
    });
    await wische(view, { x: 300, y: 400 }, { x: 160, y: 400 });
    expect((view as any).chapter).toBe(5);
  });

  it("blättert nicht bei zwei Fingern", async () => {
    const view = await baueAnsicht();
    await view.gotoPosition(MOSE, 5, null);
    const v = view as any;
    v.feuereDomEreignis("touchstart", {
      touches: [beruehrung(300, 400), beruehrung(200, 400)],
    });
    v.feuereDomEreignis("touchend", { changedTouches: [beruehrung(160, 400)] });
    await new Promise((r) => setTimeout(r, 0));
    expect(v.chapter).toBe(5);
  });

  it("blättert nicht nach einem abgebrochenen Wisch", async () => {
    const view = await baueAnsicht();
    await view.gotoPosition(MOSE, 5, null);
    const v = view as any;
    v.feuereDomEreignis("touchstart", { touches: [beruehrung(300, 400)] });
    v.feuereDomEreignis("touchcancel", {});
    v.feuereDomEreignis("touchend", { changedTouches: [beruehrung(160, 400)] });
    await new Promise((r) => setTimeout(r, 0));
    expect(v.chapter).toBe(5);
  });

  it("blättert nicht beim senkrechten Scrollen", async () => {
    const view = await baueAnsicht();
    await view.gotoPosition(MOSE, 5, null);
    await wische(view, { x: 300, y: 600 }, { x: 294, y: 200 });
    expect((view as any).chapter).toBe(5);
  });
});
