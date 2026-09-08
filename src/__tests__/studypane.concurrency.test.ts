import { describe, it, expect } from "vitest";
import { StudyPane } from "../views/StudyPane";
import { BIBLE_BOOKS } from "../data/bibleBooks";
import { mergeSettings } from "../core/settings";
import { El } from "./support/fakedom";

/**
 * Nebenläufigkeit der Adapter.
 *
 * Diese Fälle liessen sich mit dem obsidianfreien Kern allein nicht prüfen —
 * sie entstehen erst daraus, *wann* die Adapter etwas tun. Jeder von ihnen
 * hat einmal echten Schaden angerichtet.
 */

const notizDatei = { path: "Notes/Bibelstudium/1Mo 49-14 Esel.md", basename: "1Mo 49-14 Esel" };

const app: any = {
  vault: {
    // Ein Lesevorgang, der nicht sofort auflöst — wie eine echte Platte.
    cachedRead: () =>
      new Promise<string>((res) => setTimeout(() => res("---\nverse: x\n---\n\nGedanke."), 5)),
    getResourcePath: () => "",
  },
  metadataCache: { getFirstLinkpathDest: () => null },
};

const indexer: any = {
  notesFor: () => [{ file: notizDatei }],
  mentionsFor: () => [],
};
const medien: any = { forVerse: () => [], loeseAuf: () => null };

describe("StudyPane — Nebenläufigkeit", () => {
  it("zwei überlappende Zeichenvorgänge stapeln den Studienbereich doppelt", async () => {
    const container = new El();
    const pane = new StudyPane(
      app,
      container as any,
      () => mergeSettings(undefined),
      indexer,
      () => "Verstext",
      () => "Verstext",
      medien,
    );

    // Ein einzelner Durchlauf: drei Abschnitte, so ist es gedacht.
    await pane.setVerse(BIBLE_BOOKS[0], 49, 14);
    const einzeln = container.abschnitte();
    console.log("einzeln:", einzeln);

    // Zwei Auslöser dicht hintereinander: ein Versklick und gleichzeitig
    // der Rückruf des Indexers (indexer.onUpdate -> studium.refresh()).
    const a = pane.setVerse(BIBLE_BOOKS[0], 49, 15);
    const b = pane.refresh();
    await Promise.all([a, b]);
    const ueberlappend = container.abschnitte();
    console.log("überlappend:", ueberlappend);

    expect(ueberlappend).toEqual(einzeln);
  });
});
