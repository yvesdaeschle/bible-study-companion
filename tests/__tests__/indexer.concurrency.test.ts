import { describe, it, expect } from "vitest";
import { TFile } from "obsidian";
import { VaultVerseIndexer } from "../../src/indexers/VaultVerseIndexer";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { mergeSettings } from "../../src/core/settings";

/**
 * Nebenläufigkeit der Adapter.
 *
 * Diese Fälle liessen sich mit dem obsidianfreien Kern allein nicht prüfen —
 * sie entstehen erst daraus, *wann* die Adapter etwas tun. Jeder from ihnen
 * hat einmal echten Schaden angerichtet.
 */

function fakeApp(dateien: { path: string; content: string }[], verzoegerung = 1) {
  // Echte TFile-Instanzen: `processQueue` prüft mit `instanceof`, und der
  // Umbenennen-Fall lebt genau davon, dass es dieselbe Instanz bleibt.
  const files = dateien.map((d) =>
    Object.assign(new TFile(), {
      path: d.path,
      basename: d.path.split("/").pop()!.replace(/\.md$/, ""),
      extension: "md",
    }),
  );
  const contents = new Map(dateien.map((d) => [d.path, d.content]));
  const listeners: Record<string, ((...a: any[]) => void)[]> = {};

  return {
    files,
    contents,
    fire: (name: string, ...args: unknown[]) => {
      for (const fn of listeners[name] ?? []) fn(...args);
    },
    app: {
      vault: {
        getMarkdownFiles: () => files,
        getAbstractFileByPath: (p: string) => files.find((f) => f.path === p) ?? null,
        cachedRead: (f: { path: string }) =>
          new Promise<string>((res) =>
            setTimeout(() => res(contents.get(f.path) ?? ""), verzoegerung),
          ),
        on: (name: string, fn: (...a: any[]) => void) => {
          (listeners[name] ??= []).push(fn);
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
      { path: "Notes/a.md", content: "Siehe 1. Mose 49:14 dazu." },
      { path: "Notes/b.md", content: "Auch [[1. Mose 49#14]] gehört dazu." },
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
 * bekommt `(file, alterPfad)`, und `file.path` trägt bereits den neuen
 * Pfad. Wer beim Aufräumen gegen `file.path` vergleicht, findet nichts —
 * der alte Eintrag blieb liegen und der neue kam dazu.
 *
 * Bemerkenswert daran: der Entprell-Pfad, an dem das hängt, war from keinem
 * Test je betreten worden — er braucht `window.setTimeout`, und das gab es im
 * Node-Lauf nicht. Seither stellt support/fakedom.ts es bereit.
 */
describe("VaultVerseIndexer — Umbenennen", () => {
  it("zählt eine umbenannte Notiz nicht doppelt", async () => {
    const v = fakeApp([{ path: "Notes/a.md", content: "Siehe 1. Mose 49:14 dazu." }]);
    const idx = new VaultVerseIndexer(v.app, () => mergeSettings(undefined));
    idx.events();
    await idx.buildAll();
    expect(idx.countFor(BIBLE_BOOKS[0], 49, 14)).toBe(1);

    v.contents.set("Notes/b.md", v.contents.get("Notes/a.md")!);
    v.files[0].path = "Notes/b.md";
    v.files[0].basename = "b";
    v.fire("rename", v.files[0], "Notes/a.md");
    await new Promise((r) => setTimeout(r, 700));

    expect(idx.countFor(BIBLE_BOOKS[0], 49, 14), "nach dem Umbenennen").toBe(1);
    expect(idx.mentionsFor(BIBLE_BOOKS[0], 49, 14)[0]?.file.path).toBe("Notes/b.md");
    idx.dispose();
  });

  it("räumt eine gelöschte Notiz vollständig aus dem Index", async () => {
    const v = fakeApp([{ path: "Notes/a.md", content: "Siehe 1. Mose 49:14 dazu." }]);
    const idx = new VaultVerseIndexer(v.app, () => mergeSettings(undefined));
    idx.events();
    await idx.buildAll();

    v.fire("delete", v.files[0]);
    expect(idx.countFor(BIBLE_BOOKS[0], 49, 14)).toBe(0);
    idx.dispose();
  });
});

/*
 * Zwei entprellte Durchgänge, die sich überschneiden.
 *
 * `buildAll` und `MediaIndexManager.reload` haben je eine Laufnummer, weil zwei
 * überlappende Läufe dort jede Erwähnung verdoppelten. `processQueue` hatte keine
 * und hat dasselbe Problem: es entfernt eine Datei aus dem Index und trägt sie
 * nach einem `await` wieder ein. Setzt ein zweiter Durchgang dazwischen auf,
 * findet dessen `remove` nichts mehr zum Aufräumen — beide tragen ein, und
 * das Abzeichen neben der Versnummer zeigt 2 statt 1.
 *
 * Auslöser im Alltag: eine langsame Platte, eine laufende Synchronisation, oder
 * die Fünf-Sekunden-Obergrenze in `enqueue`, die einen zweiten Durchgang
 * startet, während der erste noch liest.
 */
describe("VaultVerseIndexer — überlappende Durchgänge", () => {
  it("zählt eine Notiz nicht doppelt, wenn der zweite Lauf den ersten überholt", async () => {
    const file = Object.assign(new TFile(), {
      path: "Notes/a.md",
      basename: "a",
      extension: "md",
    });
    let leseZaehler = 0;
    const app = {
      vault: {
        getMarkdownFiles: () => [file],
        getAbstractFileByPath: (p: string) => (p === file.path ? file : null),
        // Der erste Lesevorgang dauert länger als der Abstand der beiden
        // Änderungen — genau die Lücke, in der sich die Durchgänge kreuzten.
        cachedRead: () =>
          new Promise<string>((res) =>
            setTimeout(() => res("Siehe 1. Mose 49:14 dazu."), leseZaehler++ === 0 ? 1000 : 5),
          ),
        on: () => ({}),
      },
      metadataCache: { getFileCache: () => null },
    } as any;

    const idx = new VaultVerseIndexer(app, () => mergeSettings(undefined));
    const enqueue = (p: string) => (idx as unknown as { enqueue(p: string): void }).enqueue(p);

    enqueue(file.path);
    await new Promise((r) => setTimeout(r, 620));
    enqueue(file.path);
    await new Promise((r) => setTimeout(r, 1600));
    await idx.settled();

    expect(idx.countFor(BIBLE_BOOKS[0], 49, 14)).toBe(1);
    idx.dispose();
  }, 20000);

  it("wirft nach dem Abmelden nichts mehr in den Index", async () => {
    // `dispose()` löschte nur den Zeitgeber. Ein laufender Durchgang las zu
    // Ende und trug danach noch ein — beim Neuladen des Plugins lief er neben
    // dem des frischen Exemplars weiter.
    const { app } = fakeApp([{ path: "Notes/a.md", content: "Siehe 1. Mose 49:14 dazu." }], 20);
    const idx = new VaultVerseIndexer(app, () => mergeSettings(undefined));

    const laeuft = idx.buildAll();
    idx.dispose();
    await laeuft;

    expect(idx.countFor(BIBLE_BOOKS[0], 49, 14)).toBe(0);
  });
});


/*
 * Und die Kreuzung der beiden.
 *
 * `buildAll` war gegen sich selbst durch eine Laufnummer geschützt,
 * `processQueue` gegen sich selbst durch die Reihe. Gegeneinander war keins from
 * beidem geschützt: `buildAll` sammelt in eigene Maps und übernimmt sie am
 * Ende, und alles, was in der Zwischenzeit in die *laufenden* Maps written
 * oder daraus entfernt wurde, war danach weg.
 *
 * Auslöser im Alltag: `onLayoutReady` und eine anlaufende Synchronisation, oder
 * eine geänderte Einstellung (`main.ziehenNach`) während im Vault getippt wird.
 * Gemessen am echten Vault steht das Fenster 211 ms offen — 3885 Notizen,
 * 11,3 MB.
 */
describe("VaultVerseIndexer — Gesamtaufbau und entprellter Durchgang", () => {
  function vieleNotizen(count: number, content: string) {
    const contents = new Map<string, string>();
    for (let i = 0; i < count; i++) contents.set(`Notes/n${i}.md`, content);
    return contents;
  }

  function baueApp(contents: Map<string, string>, leseVerzoegerung: number) {
    const files = [...contents.keys()].map((p) =>
      Object.assign(new TFile(), {
        path: p,
        basename: p.split("/").pop()!.replace(/\.md$/, ""),
        extension: "md",
      }),
    );
    const listeners: Record<string, ((...a: any[]) => void)[]> = {};
    return {
      files,
      fire: (name: string, ...args: unknown[]) => {
        for (const fn of listeners[name] ?? []) fn(...args);
      },
      app: {
        vault: {
          getMarkdownFiles: () => files.filter((f) => contents.has(f.path)),
          getAbstractFileByPath: (p: string) =>
            contents.has(p) ? (files.find((f) => f.path === p) ?? null) : null,
          cachedRead: (f: { path: string }) =>
            new Promise<string>((res) =>
              setTimeout(() => res(contents.get(f.path) ?? ""), leseVerzoegerung),
            ),
          on: (name: string, fn: (...a: any[]) => void) => {
            (listeners[name] ??= []).push(fn);
            return {};
          },
        },
        metadataCache: { getFileCache: () => null },
      } as any,
    };
  }

  it("lässt eine während des Neuaufbaus gelöschte Notiz nicht zurückkommen", async () => {
    const contents = vieleNotizen(120, "Siehe 1. Mose 49:14 dazu.");
    const v = baueApp(contents, 2);
    const idx = new VaultVerseIndexer(v.app, () => mergeSettings(undefined));
    idx.events();

    await idx.buildAll();
    expect(idx.countFor(BIBLE_BOOKS[0], 49, 14)).toBe(120);

    const rebuildTimer = idx.buildAll();
    await new Promise((r) => setTimeout(r, 30));
    contents.delete("Notes/n0.md");
    v.fire("delete", v.files[0]);
    expect(idx.countFor(BIBLE_BOOKS[0], 49, 14), "direkt nach dem Löschen").toBe(119);

    await rebuildTimer;
    await idx.settled();

    expect(idx.countFor(BIBLE_BOOKS[0], 49, 14), "nach dem Neuaufbau").toBe(119);
    idx.dispose();
  }, 20000);

  it("verliert die Änderung einer während des Neuaufbaus geänderten Notiz nicht", async () => {
    // Genug Dateien, dass der Neuaufbau länger dauert als die Entprellung.
    const contents = vieleNotizen(1500, "Nichts hier.");
    const v = baueApp(contents, 1);
    const idx = new VaultVerseIndexer(v.app, () => mergeSettings(undefined));
    idx.events();
    await idx.buildAll();
    expect(idx.countFor(BIBLE_BOOKS[0], 49, 14)).toBe(0);

    const rebuildTimer = idx.buildAll();
    await new Promise((r) => setTimeout(r, 30));
    contents.set("Notes/n0.md", "Siehe 1. Mose 49:14 dazu.");
    v.fire("modify", v.files[0]);

    await rebuildTimer;
    await new Promise((r) => setTimeout(r, 900));
    await idx.settled();

    expect(idx.countFor(BIBLE_BOOKS[0], 49, 14), "die Änderung steht im Index").toBe(1);
    idx.dispose();
  }, 30000);
});
