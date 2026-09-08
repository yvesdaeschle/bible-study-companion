import { describe, it, expect } from "vitest";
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
  const files = dateien.map((d) => ({
    path: d.path,
    basename: d.path.split("/").pop()!.replace(/\.md$/, ""),
    extension: "md",
  }));
  const inhalte = new Map(dateien.map((d) => [d.path, d.inhalt]));
  return {
    vault: {
      getMarkdownFiles: () => files,
      getAbstractFileByPath: (p: string) => files.find((f) => f.path === p) ?? null,
      cachedRead: (f: { path: string }) =>
        new Promise<string>((res) =>
          setTimeout(() => res(inhalte.get(f.path) ?? ""), verzoegerung),
        ),
      on: () => ({}),
    },
    metadataCache: { getFileCache: () => null },
  } as any;
}

describe("VaultVerseIndexer — Nebenläufigkeit", () => {
  it("zwei gleichzeitige buildAll() verdoppeln jede Erwähnung", async () => {
    const app = fakeApp([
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
