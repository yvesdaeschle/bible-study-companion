import { describe, it, expect } from "vitest";
import { BibleReaderView } from "../views/BibleReaderView";
import { BIBLE_BOOKS } from "../data/bibleBooks";
import { mergeSettings } from "../core/settings";
import { El } from "./support/fakedom";
import { TFile } from "obsidian";

/**
 * Nebenläufigkeit der Adapter.
 *
 * Diese Fälle liessen sich mit dem obsidianfreien Kern allein nicht prüfen —
 * sie entstehen erst daraus, *wann* die Adapter etwas tun. Jeder von ihnen
 * hat einmal echten Schaden angerichtet.
 */

const MOSE = BIBLE_BOOKS[0];           // 1. Mose
const MATTHAEUS = BIBLE_BOOKS[39];     // Matthäus

function kapitel(text: string) { return `# X\n\n***\n\n###### 1\n${text}\n`; }

/** Die 1.-Mose-Datei liest langsam, die Matthäus-Datei schnell. */
const dateien: Record<string, { inhalt: string; ms: number }> = {
  "Resources/Bibel/01 1. Mose/1. Mose 1.md": { inhalt: kapitel("ALTER VERS AUS 1. MOSE"), ms: 40 },
  "Resources/Bibel/40 Matthäus/Matthäus 1.md": { inhalt: kapitel("NEUER VERS AUS MATTHAEUS"), ms: 1 },
};

const app: any = {
  vault: {
    getAbstractFileByPath: (p: string) => {
      const d = dateien[p.normalize("NFC")];
      if (!d) return null;
      const f = new TFile();
      f.path = p;
      return f;
    },
    cachedRead: (f: any) =>
      new Promise<string>((res) => setTimeout(() => res(dateien[f.path.normalize("NFC")].inhalt), dateien[f.path.normalize("NFC")].ms)),
  },
  metadataCache: { getFirstLinkpathDest: () => null },
  workspace: { requestSaveLayout: () => {} },
};

const indexer: any = { countFor: () => 0, notesFor: () => [], mentionsFor: () => [], onUpdate: () => () => {} };
const medien: any = { forVerse: () => [], loeseAuf: () => null };

function textImBaum(e: El): string {
  return [e.text, ...e.children.map(textImBaum)].filter(Boolean).join(" | ");
}

describe("BibleReaderView — Nebenläufigkeit", () => {
  it("ein spät zurückkommendes Kapitel überschreibt das neuere", async () => {
    const leaf: any = { app };
    const view = new BibleReaderView(leaf, () => mergeSettings(undefined), indexer, medien);
    (view as any).app = app;
    await view.onOpen();

    // Zwei Sprünge dicht hintereinander — wie zwei Klicks auf ›, oder
    // Omnibox-Eingabe während das vorige Kapitel noch lädt.
    const langsam = view.gotoPosition(MOSE, 1, null);        // liest 40 ms
    const schnell = view.gotoPosition(MATTHAEUS, 1, null);   // liest 1 ms
    await Promise.all([langsam, schnell]);

    const titel = (view as any).titelTextEl.text;
    const angezeigt = textImBaum((view as any).inhaltEl);
    console.log("Titel:", titel);
    console.log("Angezeigt:", angezeigt);
    console.log("view.book:", (view as any).book.name, "chapter:", (view as any).chapter);

    expect(angezeigt).toContain("MATTHAEUS");
    expect(angezeigt).not.toContain("1. MOSE");
  });
});

describe("BibleReaderView — Folge der Verwechslung", () => {
  it("die Markierung landet in der Datei, die gar nicht angezeigt wird", async () => {
    const { highlightWholeVerse } = await import(
      "../core/highlightOps"
    );
    const geschrieben: { pfad: string; inhalt: string }[] = [];
    const app2: any = {
      vault: {
        getAbstractFileByPath: app.vault.getAbstractFileByPath,
        cachedRead: app.vault.cachedRead,
        read: (f: any) => Promise.resolve(dateien[f.path.normalize("NFC")].inhalt),
        modify: (f: any, inhalt: string) => {
          geschrieben.push({ pfad: f.path, inhalt });
          return Promise.resolve();
        },
        process: async (f: any, fn: (d: string) => string) => {
          const neu = fn(dateien[f.path.normalize("NFC")].inhalt);
          geschrieben.push({ pfad: f.path, inhalt: neu });
          return neu;
        },
      },
      metadataCache: { getFirstLinkpathDest: () => null },
      workspace: { requestSaveLayout: () => {} },
    };
    const view = new BibleReaderView({ app: app2 } as any, () => mergeSettings(undefined), indexer, medien);
    (view as any).app = app2;
    await view.onOpen();

    await Promise.all([view.gotoPosition(MOSE, 1, null), view.gotoPosition(MATTHAEUS, 1, null)]);
    console.log("Auf dem Bildschirm steht:", textImBaum((view as any).inhaltEl));

    // Der Nutzer klickt auf Vers 1 und wählt Rot — der Vers, den er sieht.
    await (view as any).schreibeAenderung(1, (t: string) => highlightWholeVerse(t, "rot"));

    console.log("Geschrieben wurde in:", geschrieben.map((g) => g.pfad));
    console.log("Neuer Inhalt:", JSON.stringify(geschrieben[0]?.inhalt));
    // Die Bedingung, um die es geht: geschrieben wird in die Datei, deren Text
    // auf dem Schirm steht — nicht in die, die zuletzt angefordert wurde.
    const angezeigt = textImBaum((view as any).inhaltEl);
    const buchAufDemSchirm = angezeigt.includes("MATTHAEUS") ? "Matthäus" : "1. Mose";
    expect(
      geschrieben[0].pfad,
      `Auf dem Schirm steht ${buchAufDemSchirm}, geschrieben wurde in ${geschrieben[0].pfad}`,
    ).toContain(buchAufDemSchirm);
  });
});
