import { describe, it, expect } from "vitest";
import { TFile } from "obsidian";
import { VaultVerseIndexer } from "../indexers/VaultVerseIndexer";
import { BIBLE_BOOKS } from "../data/bibleBooks";
import { mergeSettings } from "../core/settings";

/**
 * Nebenläufigkeit der Adapter.
 *
 * Diese Fälle liessen sich mit dem obsidianfreien Kern allein nicht prüfen —
 * sie entstehen erst daraus, *wann* die Adapter etwas tun. Jeder von ihnen
 * hat einmal echten Schaden angerichtet.
 */

function fakeApp(dateien: { path: string; inhalt: string }[], verzoegerung = 1) {
  // Echte TFile-Instanzen: `arbeiteAb` prüft mit `instanceof`, und der
  // Umbenennen-Fall lebt genau davon, dass es dieselbe Instanz bleibt.
  const files = dateien.map((d) =>
    Object.assign(new TFile(), {
      path: d.path,
      basename: d.path.split("/").pop()!.replace(/\.md$/, ""),
      extension: "md",
    }),
  );
  const inhalte = new Map(dateien.map((d) => [d.path, d.inhalt]));
  const zuhoerer: Record<string, ((...a: any[]) => void)[]> = {};

  return {
    files,
    inhalte,
    feuere: (name: string, ...args: unknown[]) => {
      for (const fn of zuhoerer[name] ?? []) fn(...args);
    },
    app: {
      vault: {
        getMarkdownFiles: () => files,
        getAbstractFileByPath: (p: string) => files.find((f) => f.path === p) ?? null,
        cachedRead: (f: { path: string }) =>
          new Promise<string>((res) =>
            setTimeout(() => res(inhalte.get(f.path) ?? ""), verzoegerung),
          ),
        on: (name: string, fn: (...a: any[]) => void) => {
          (zuhoerer[name] ??= []).push(fn);
          return {};
        },
      },
      metadataCache: { getFileCache: () => null },
    } as any,
  };
}


describe("VaultVerseIndexer — Nebenläufigkeit", () => {
  it("zwei gleichzeitige buildAll() verdoppeln jede Erwähnung", async () => {
    const { app } = fakeApp([
      { path: "Notes/a.md", inhalt: "Siehe 1. Mose 49:14 dazu." },
      { path: "Notes/b.md", inhalt: "Auch [[1. Mose 49#14]] gehört dazu." },
    ]);
    const idx = new VaultVerseIndexer(app, () => mergeSettings(undefined));

    // Ein einzelner Durchlauf: der Sollwert.
    await idx.buildAll();
    const einfach = idx.countFor(BIBLE_BOOKS[0], 49, 14);

    // Zwei Durchläufe, die sich überlappen — z. B. onLayoutReady und der
    // entprellte Neuaufbau nach einer Einstellungsänderung.
    await Promise.all([idx.buildAll(), idx.buildAll()]);
    const doppelt = idx.countFor(BIBLE_BOOKS[0], 49, 14);

    console.log("einzeln:", einfach, "— überlappend:", doppelt);
    expect(doppelt).toBe(einfach); // schlägt fehl: 4 statt 2
  });
});

/**
 * Obsidian benennt die TFile-Instanz an Ort und Stelle um: der Rückruf
 * bekommt `(datei, alterPfad)`, und `datei.path` trägt bereits den neuen
 * Pfad. Wer beim Aufräumen gegen `file.path` vergleicht, findet nichts —
 * der alte Eintrag blieb liegen und der neue kam dazu.
 *
 * Bemerkenswert daran: der Entprell-Pfad, an dem das hängt, war von keinem
 * Test je betreten worden — er braucht `window.setTimeout`, und das gab es im
 * Node-Lauf nicht. Seither stellt support/fakedom.ts es bereit.
 */
describe("VaultVerseIndexer — Umbenennen", () => {
  it("zählt eine umbenannte Notiz nicht doppelt", async () => {
    const v = fakeApp([{ path: "Notes/a.md", inhalt: "Siehe 1. Mose 49:14 dazu." }]);
    const idx = new VaultVerseIndexer(v.app, () => mergeSettings(undefined));
    idx.events();
    await idx.buildAll();
    expect(idx.countFor(BIBLE_BOOKS[0], 49, 14)).toBe(1);

    v.inhalte.set("Notes/b.md", v.inhalte.get("Notes/a.md")!);
    v.files[0].path = "Notes/b.md";
    v.files[0].basename = "b";
    v.feuere("rename", v.files[0], "Notes/a.md");
    await new Promise((r) => setTimeout(r, 700));

    expect(idx.countFor(BIBLE_BOOKS[0], 49, 14), "nach dem Umbenennen").toBe(1);
    expect(idx.mentionsFor(BIBLE_BOOKS[0], 49, 14)[0]?.file.path).toBe("Notes/b.md");
    idx.dispose();
  });

  it("räumt eine gelöschte Notiz vollständig aus dem Index", async () => {
    const v = fakeApp([{ path: "Notes/a.md", inhalt: "Siehe 1. Mose 49:14 dazu." }]);
    const idx = new VaultVerseIndexer(v.app, () => mergeSettings(undefined));
    idx.events();
    await idx.buildAll();

    v.feuere("delete", v.files[0]);
    expect(idx.countFor(BIBLE_BOOKS[0], 49, 14)).toBe(0);
    idx.dispose();
  });
});
