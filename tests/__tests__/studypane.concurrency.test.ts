import { describe, it, expect } from "vitest";
import { StudyPane } from "../../src/views/StudyPane";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { mergeSettings } from "../../src/core/settings";
import { El } from "./support/fakedom";
import { TFile } from "obsidian";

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
      async () => {},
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

/**
 * Unter einem offenen Bearbeitungsfeld wird nicht umgebaut.
 *
 * Der Indexer meldet sich nach *jeder* Änderung im Vault — eine
 * Synchronisation im Hintergrund genügt, und die Bibel-Ansicht reicht das an
 * `refresh()` weiter. Wurde daraufhin neu gezeichnet, entstand die Textarea
 * neu: der Entwurf überlebte, aber der Cursor sprang ans Ende.
 */
describe("StudyPane — offenes Bearbeitungsfeld", () => {
  function bereich() {
    const container = new El();
    const pane = new StudyPane(
      app,
      container as any,
      () => mergeSettings(undefined),
      indexer,
      () => "Verstext",
      () => "Verstext",
      medien,
      async () => {},
    );
    return { container, pane };
  }

  /** Die Textarea im aufgebauten Baum, falls eine dasteht. */
  function feld(e: El): El | null {
    if (e.tag === "textarea") return e;
    for (const kind of e.children) {
      const treffer = feld(kind);
      if (treffer) return treffer;
    }
    return null;
  }

  it("baut den Bereich nicht neu, solange bearbeitet wird", async () => {
    const { container, pane } = bereich();
    await pane.setVerse(BIBLE_BOOKS[0], 49, 14);

    await (pane as any).editor.beginne(notizDatei, "Alter Inhalt");
    expect(pane.bearbeitetGerade()).toBe(true);
    const offenesFeld = feld(container);
    expect(offenesFeld, "das Feld steht offen").not.toBeNull();

    // Der Indexer meldet sich — irgendeine Datei im Vault hat sich geändert.
    await pane.refresh();

    expect(feld(container), "dieselbe Textarea, nicht eine neue").toBe(offenesFeld);
    expect(pane.hatAusstehendenNeuaufbau(), "nachgeholt wird später").toBe(true);
  });

  it("holt den Neuaufbau nach, sobald das Feld zugeht", async () => {
    const { container, pane } = bereich();
    await pane.setVerse(BIBLE_BOOKS[0], 49, 14);
    await (pane as any).editor.beginne(notizDatei, "Alter Inhalt");
    await pane.refresh();
    expect(pane.hatAusstehendenNeuaufbau()).toBe(true);

    await (pane as any).verwirfEntwurf();

    expect(pane.bearbeitetGerade()).toBe(false);
    expect(pane.hatAusstehendenNeuaufbau(), "nachgeholt").toBe(false);
    expect(feld(container), "kein Feld mehr").toBeNull();
  });

  it("zeichnet ohne offenes Feld wie bisher neu", async () => {
    const { container, pane } = bereich();
    await pane.setVerse(BIBLE_BOOKS[0], 49, 14);
    const vorher = container.abschnitte();

    await pane.refresh();

    expect(container.abschnitte()).toEqual(vorher);
    expect(pane.hatAusstehendenNeuaufbau()).toBe(false);
  });
});

/**
 * Was beim Speichern aus dem Feld in die Datei geht — und was nicht.
 */
describe("StudyPane — Speichern", () => {
  function bereichMitDatei(startInhalt: string) {
    let inhalt = startInhalt;
    // Eine echte TFile-Instanz: `sichereEntwurf` prüft mit `instanceof`.
    const datei: any = Object.assign(new TFile(), {
      path: notizDatei.path,
      basename: notizDatei.basename,
    });
    const eigenerApp: any = {
      vault: {
        cachedRead: async () => inhalt,
        getAbstractFileByPath: (p: string) => (p === datei.path ? datei : null),
        process: async (_f: unknown, fn: (d: string) => string) => {
          inhalt = fn(inhalt);
          return inhalt;
        },
        getResourcePath: () => "",
      },
      metadataCache: { getFirstLinkpathDest: () => null },
    };
    const container = new El();
    const pane = new StudyPane(
      eigenerApp,
      container as any,
      () => mergeSettings(undefined),
      { notesFor: () => [{ file: datei }], mentionsFor: () => [] } as any,
      () => "Verstext",
      () => "Verstext",
      medien,
      async () => {},
    );
    return { pane, datei, inhalt: () => inhalt };
  }

  const meldungen = () => ((globalThis as any).__notices ?? []) as string[];

  it("schreibt eine geänderte Notiz", async () => {
    const v = bereichMitDatei("---\nverse: x\n---\n\nAlt.");
    (globalThis as any).__notices = [];
    await v.pane.setVerse(BIBLE_BOOKS[0], 49, 14);
    await (v.pane as any).editor.beginne(v.datei, "---\nverse: x\n---\n\nAlt.");
    (v.pane as any).editor.entwurf = "---\nverse: x\n---\n\nNeu.";
    await (v.pane as any).speichereEntwurf();

    expect(v.inhalt()).toContain("Neu.");
    expect(v.pane.bearbeitetGerade()).toBe(false);
  });

  it("verwirft einen geleerten Entwurf nicht stillschweigend", async () => {
    const v = bereichMitDatei("---\nverse: x\n---\n\nWichtiger Gedanke.");
    await v.pane.setVerse(BIBLE_BOOKS[0], 49, 14);
    await (v.pane as any).editor.beginne(v.datei, "---\nverse: x\n---\n\nWichtiger Gedanke.");
    (globalThis as any).__notices = [];
    (v.pane as any).editor.entwurf = "   ";
    await (v.pane as any).speichereEntwurf();

    expect(v.inhalt(), "die Datei bleibt, wie sie war").toContain("Wichtiger Gedanke.");
    expect(meldungen().join(" "), "und es wird gesagt").toContain("nicht geleert");
    expect(v.pane.bearbeitetGerade(), "das Feld bleibt offen").toBe(true);
  });

  it("meldet einen Konflikt, statt die fremde Änderung zu überschreiben", async () => {
    const v = bereichMitDatei("---\nverse: x\n---\n\nAlt.");
    await v.pane.setVerse(BIBLE_BOOKS[0], 49, 14);
    await (v.pane as any).editor.beginne(v.datei, "---\nverse: x\n---\n\nAlt.");
    // Ein zweiter Tab oder die Synchronisation schreibt dazwischen.
    await (v as any).pane.app.vault.process(v.datei, () => "---\nverse: x\n---\n\nVON AUSSEN.");
    (globalThis as any).__notices = [];
    (v.pane as any).editor.entwurf = "---\nverse: x\n---\n\nMeins.";
    await (v.pane as any).speichereEntwurf();

    expect(v.inhalt()).toContain("VON AUSSEN.");
    expect(meldungen().join(" ")).toContain("anderswo geändert");
    expect(v.pane.bearbeitetGerade(), "der Entwurf bleibt stehen").toBe(true);
  });
});

/*
 * Der Auszug einer Erwähnung geht durch den Markdown-Renderer.
 *
 * Vorher wurde er in fünf `createSpan` zerlegt und stand damit als Rohtext in
 * der Karte: `![[1. Mose 1#1-3]]`, `**fett**` und Aufzählungsstriche waren
 * wörtlich zu lesen — während die Notizkarten direkt darüber längst gerendert
 * wurden. Der Ersatz für `MarkdownRenderer` legt den übergebenen Quelltext in
 * ein Kind; daran lässt sich prüfen, *dass* und *womit* gerendert wurde.
 */
describe("StudyPane — Erwähnungen", () => {
  /** Der Text, den der Renderer bekommen hat — oder null. */
  function gerendert(container: El): string | null {
    let treffer: string | null = null;
    const gehe = (e: El) => {
      if (e.cls.includes("bsc-card-body") && e.cls.includes("markdown-rendered")) {
        treffer = e.children.map((k) => k.text).join("");
      }
      e.children.forEach(gehe);
    };
    gehe(container);
    return treffer;
  }

  async function zeichne(mention: unknown, snippet: unknown): Promise<El> {
    const container = new El();
    const pane = new StudyPane(
      app,
      container as any,
      () => mergeSettings(undefined),
      {
        notesFor: () => [],
        mentionsFor: () => [
          { file: { path: "Notes/test.md", basename: "test" }, quellpfad: "Notes/test.md", mention, snippet },
        ],
      } as any,
      () => "Verstext",
      () => "Verstext",
      medien,
      async () => {},
    );
    await pane.setVerse(BIBLE_BOOKS[0], 1, 1);
    return container;
  }

  it("reicht den Auszug an den Renderer, statt ihn als Text zu setzen", async () => {
    const container = await zeichne(
      { matchText: "![[1. Mose 1#1-3]]", line: 4, form: "wikilink" },
      { text: "![[1. Mose 1#1-3]]", matchStart: 0, matchEnd: 18, truncatedBefore: false, truncatedAfter: false },
    );
    expect(gerendert(container)).toBe("![[1. Mose 1#1-3]]");
  });

  it("umschliesst eine Fliesstext-Fundstelle, bevor gerendert wird", async () => {
    const container = await zeichne(
      { matchText: "1. Mose 1:1", line: 9, form: "plain" },
      { text: "Vorher 1. Mose 1:1 nachher", matchStart: 7, matchEnd: 18, truncatedBefore: false, truncatedAfter: false },
    );
    expect(gerendert(container)).toBe(
      'Vorher <span class="bsc-mention">1. Mose 1:1</span> nachher',
    );
  });

  it("umschliesst einen Wiki-Link gerade nicht — sonst löst Obsidian ihn nicht auf", async () => {
    const container = await zeichne(
      { matchText: "[[1. Mose 1#1]]", line: 1, form: "wikilink" },
      { text: "Siehe [[1. Mose 1#1]] dazu", matchStart: 6, matchEnd: 21, truncatedBefore: false, truncatedAfter: false },
    );
    expect(gerendert(container)).not.toContain("<span");
    expect(gerendert(container)).toBe("Siehe [[1. Mose 1#1]] dazu");
  });
});

/*
 * Ein Ordner, der die Erwähnungen überdeckt.
 *
 * Die Einstellung „Ordner von der Erwähnungssuche ausnehmen" gab es längst;
 * sie ist ab Werk leer, und nichts sagte dem Nutzer, dass es sie gibt.
 * Nachgerechnet am echten Vault: von 9458 gefundenen Bibelstellen stammten
 * 9356 aus einem OneNote-Import und 102 aus dem laufenden Studium — der
 * Studienbereich zeigte 99 % Rauschen.
 */
describe("StudyPane — Hinweis auf einen überdeckenden Ordner", () => {
  function erwaehnung(pfad: string) {
    return {
      file: { path: pfad, basename: pfad.split("/").pop()!.replace(/\.md$/, "") },
      quellpfad: pfad,
      mention: { matchText: "1Mo 49:14", line: 1 },
      snippet: { text: "…", matchStart: 0, matchEnd: 1, truncatedBefore: false, truncatedAfter: false },
    };
  }

  async function bereichMit(pfade: string[]) {
    const ausgenommen: string[] = [];
    const container = new El();
    const pane = new StudyPane(
      app,
      container as any,
      () => mergeSettings(undefined),
      { notesFor: () => [], mentionsFor: () => pfade.map(erwaehnung) } as any,
      () => "Verstext",
      () => "Verstext",
      medien,
      async (ordner: string) => { ausgenommen.push(ordner); },
    );
    await pane.setVerse(BIBLE_BOOKS[0], 49, 14);
    return { container, ausgenommen };
  }

  /** Der Hinweiskasten, falls er gezeichnet wurde. */
  function kasten(el: El): El | null {
    if (el.cls.includes("bsc-study-uebermacht")) return el;
    for (const kind of el.children) {
      const treffer = kasten(kind);
      if (treffer) return treffer;
    }
    return null;
  }

  const ausArchiv = (n: number) => Array.from({ length: n }, (_, i) => `_Archive/n${i}.md`);
  const ausNotizen = (n: number) => Array.from({ length: n }, (_, i) => `Notes/n${i}.md`);

  it("nennt den Ordner und wie viel er stellt", async () => {
    const v = await bereichMit([...ausArchiv(18), ...ausNotizen(2)]);
    const k = kasten(v.container);
    expect(k, "der Hinweis steht da").not.toBeNull();
    const text = k!.children.map((c) => c.text).join(" ");
    expect(text).toContain("18 von 20");
    expect(text).toContain("_Archive");
  });

  it("nimmt den Ordner aus, wenn der Knopf gedrückt wird", async () => {
    const v = await bereichMit([...ausArchiv(18), ...ausNotizen(2)]);
    const knopf = kasten(v.container)!.children.find((c) => c.tag === "button")!;
    (knopf.onclick as () => void)();
    expect(v.ausgenommen).toEqual(["_Archive"]);
  });

  it("schweigt, wenn sich die Erwähnungen verteilen", async () => {
    const v = await bereichMit([...ausArchiv(10), ...ausNotizen(10)]);
    expect(kasten(v.container)).toBeNull();
  });

  it("schweigt bei wenigen Erwähnungen", async () => {
    const v = await bereichMit(ausArchiv(4));
    expect(kasten(v.container)).toBeNull();
  });
});
