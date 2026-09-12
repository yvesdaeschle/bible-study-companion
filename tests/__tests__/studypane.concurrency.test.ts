import { describe, it, expect } from "vitest";
import { StudyPane } from "../../src/views/StudyPane";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { mergeSettings } from "../../src/core/settings";
import { El } from "./support/fakedom";
import { TFile } from "obsidian";

/**
 * Concurrency in the adapters.
 *
 * These cases could not be checked against the Obsidian-free core alone — they
 * arise only from *when* the adapters do something. Every one of them has done
 * real damage at some point.
 */

const noteFile = { path: "Notes/Bibelstudium/1Mo 49-14 Esel.md", basename: "1Mo 49-14 Esel" };

const app: any = {
  vault: {
    // A read that does not resolve immediately — like a real disk.
    cachedRead: () =>
      new Promise<string>((res) => setTimeout(() => res("---\nverse: x\n---\n\nGedanke."), 5)),
    getResourcePath: () => "",
  },
  metadataCache: { getFirstLinkpathDest: () => null },
};

const indexer: any = {
  notesFor: () => [{ file: noteFile }],
  mentionsFor: () => [],
};
const media: any = { forVerse: () => [], resolve: () => null };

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
      media,
      async () => {},
    );

    // A single pass: three sections, as intended.
    await pane.setVerse(BIBLE_BOOKS[0], 49, 14);
    const einzeln = container.spans();
    console.log("einzeln:", einzeln);

    // Two triggers in quick succession: a verse click and at the same time
    // the indexer's callback (indexer.onUpdate -> study.refresh()).
    const a = pane.setVerse(BIBLE_BOOKS[0], 49, 15);
    const b = pane.refresh();
    await Promise.all([a, b]);
    const overlapping = container.spans();
    console.log("überlappend:", overlapping);

    expect(overlapping).toEqual(einzeln);
  });
});

/**
 * Nothing is rebuilt underneath an open editing field.
 *
 * The indexer reports after *every* change in the vault — a background sync is
 * enough, and the Bible view passes it on to `refresh()`. Redrawing on that
 * recreated the textarea: the draft survived, but the cursor jumped to the
 * end.
 */
describe("StudyPane — offenes Bearbeitungsfeld", () => {
  function area() {
    const container = new El();
    const pane = new StudyPane(
      app,
      container as any,
      () => mergeSettings(undefined),
      indexer,
      () => "Verstext",
      () => "Verstext",
      media,
      async () => {},
    );
    return { container, pane };
  }

  /** The textarea in the built tree, if there is one. */
  function field(e: El): El | null {
    if (e.tag === "textarea") return e;
    for (const kind of e.children) {
      const match = field(kind);
      if (match) return match;
    }
    return null;
  }

  it("baut den Bereich nicht neu, solange bearbeitet wird", async () => {
    const { container, pane } = area();
    await pane.setVerse(BIBLE_BOOKS[0], 49, 14);

    await (pane as any).editor.begin(noteFile, "Alter Inhalt");
    expect(pane.isEditing()).toBe(true);
    const openField = field(container);
    expect(openField, "das Feld steht offen").not.toBeNull();

    // The indexer reports — some file in the vault has changed.
    await pane.refresh();

    expect(field(container), "dieselbe Textarea, nicht eine neue").toBe(openField);
    expect(pane.hasPendingRebuild(), "nachgeholt wird später").toBe(true);
  });

  it("holt den Neuaufbau nach, sobald das Feld zugeht", async () => {
    const { container, pane } = area();
    await pane.setVerse(BIBLE_BOOKS[0], 49, 14);
    await (pane as any).editor.begin(noteFile, "Alter Inhalt");
    await pane.refresh();
    expect(pane.hasPendingRebuild()).toBe(true);

    await (pane as any).discardDraft();

    expect(pane.isEditing()).toBe(false);
    expect(pane.hasPendingRebuild(), "nachgeholt").toBe(false);
    expect(field(container), "kein Feld mehr").toBeNull();
  });

  it("zeichnet ohne offenes Feld wie bisher neu", async () => {
    const { container, pane } = area();
    await pane.setVerse(BIBLE_BOOKS[0], 49, 14);
    const before = container.spans();

    await pane.refresh();

    expect(container.spans()).toEqual(before);
    expect(pane.hasPendingRebuild()).toBe(false);
  });
});

/**
 * What goes from the field into the file on save — and what does not.
 */
describe("StudyPane — Speichern", () => {
  function areaWithFile(startContent: string) {
    let content = startContent;
    // A real TFile instance: the save path checks with `instanceof`.
    const file: any = Object.assign(new TFile(), {
      path: noteFile.path,
      basename: noteFile.basename,
    });
    const eigenerApp: any = {
      vault: {
        cachedRead: async () => content,
        getAbstractFileByPath: (p: string) => (p === file.path ? file : null),
        process: async (_f: unknown, fn: (d: string) => string) => {
          content = fn(content);
          return content;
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
      { notesFor: () => [{ file: file }], mentionsFor: () => [] } as any,
      () => "Verstext",
      () => "Verstext",
      media,
      async () => {},
    );
    return { pane, file, content: () => content };
  }

  const notices = () => ((globalThis as any).__notices ?? []) as string[];

  it("schreibt eine geänderte Notiz", async () => {
    const v = areaWithFile("---\nverse: x\n---\n\nAlt.");
    (globalThis as any).__notices = [];
    await v.pane.setVerse(BIBLE_BOOKS[0], 49, 14);
    await (v.pane as any).editor.begin(v.file, "---\nverse: x\n---\n\nAlt.");
    (v.pane as any).editor.draft = "---\nverse: x\n---\n\nNeu.";
    await (v.pane as any).saveDraft();

    expect(v.content()).toContain("Neu.");
    expect(v.pane.isEditing()).toBe(false);
  });

  it("verwirft einen geleerten Entwurf nicht stillschweigend", async () => {
    const v = areaWithFile("---\nverse: x\n---\n\nWichtiger Gedanke.");
    await v.pane.setVerse(BIBLE_BOOKS[0], 49, 14);
    await (v.pane as any).editor.begin(v.file, "---\nverse: x\n---\n\nWichtiger Gedanke.");
    (globalThis as any).__notices = [];
    (v.pane as any).editor.draft = "   ";
    await (v.pane as any).saveDraft();

    expect(v.content(), "die Datei bleibt, wie sie war").toContain("Wichtiger Gedanke.");
    expect(notices().join(" "), "und es wird gesagt").toContain("nicht geleert");
    expect(v.pane.isEditing(), "das Feld bleibt offen").toBe(true);
  });

  it("meldet einen Konflikt, statt die fremde Änderung zu überschreiben", async () => {
    const v = areaWithFile("---\nverse: x\n---\n\nAlt.");
    await v.pane.setVerse(BIBLE_BOOKS[0], 49, 14);
    await (v.pane as any).editor.begin(v.file, "---\nverse: x\n---\n\nAlt.");
    // A second tab or sync writes in between.
    await (v as any).pane.app.vault.process(v.file, () => "---\nverse: x\n---\n\nVON AUSSEN.");
    (globalThis as any).__notices = [];
    (v.pane as any).editor.draft = "---\nverse: x\n---\n\nMeins.";
    await (v.pane as any).saveDraft();

    expect(v.content()).toContain("VON AUSSEN.");
    expect(notices().join(" ")).toContain("anderswo geändert");
    expect(v.pane.isEditing(), "der Entwurf bleibt stehen").toBe(true);
  });
});

/*
 * A mention's snippet goes through the Markdown renderer.
 *
 * Before, it was split into five `createSpan` calls and therefore sat in the
 * card as raw text: `![[1. Mose 1#1-3]]`, `**fett**` and bullet dashes were
 * readable literally — while the note cards directly above had long been
 * rendered. The stand-in for `MarkdownRenderer` puts the source it receives
 * into a child; that is how *whether* and *with what* it rendered can be
 * checked.
 */
describe("StudyPane — Erwähnungen", () => {
  /** The text the renderer received — or null. */
  function gerendert(container: El): string | null {
    let match: string | null = null;
    const walk = (e: El) => {
      if (e.cls.includes("bsc-card-body") && e.cls.includes("markdown-rendered")) {
        match = e.children.map((k) => k.text).join("");
      }
      e.children.forEach(walk);
    };
    walk(container);
    return match;
  }

  async function draw(mention: unknown, snippet: unknown): Promise<El> {
    const container = new El();
    const pane = new StudyPane(
      app,
      container as any,
      () => mergeSettings(undefined),
      {
        notesFor: () => [],
        mentionsFor: () => [
          { file: { path: "Notes/test.md", basename: "test" }, sourcePath: "Notes/test.md", mention, snippet },
        ],
      } as any,
      () => "Verstext",
      () => "Verstext",
      media,
      async () => {},
    );
    await pane.setVerse(BIBLE_BOOKS[0], 1, 1);
    return container;
  }

  it("reicht den Auszug an den Renderer, statt ihn als Text zu setzen", async () => {
    const container = await draw(
      { matchText: "![[1. Mose 1#1-3]]", line: 4, form: "wikilink" },
      { text: "![[1. Mose 1#1-3]]", matchStart: 0, matchEnd: 18, truncatedBefore: false, truncatedAfter: false },
    );
    expect(gerendert(container)).toBe("![[1. Mose 1#1-3]]");
  });

  it("umschliesst eine Fliesstext-Fundstelle, bevor gerendert wird", async () => {
    const container = await draw(
      { matchText: "1. Mose 1:1", line: 9, form: "plain" },
      { text: "Vorher 1. Mose 1:1 nachher", matchStart: 7, matchEnd: 18, truncatedBefore: false, truncatedAfter: false },
    );
    expect(gerendert(container)).toBe(
      'Vorher <span class="bsc-mention">1. Mose 1:1</span> nachher',
    );
  });

  it("umschliesst einen Wiki-Link gerade nicht — sonst löst Obsidian ihn nicht auf", async () => {
    const container = await draw(
      { matchText: "[[1. Mose 1#1]]", line: 1, form: "wikilink" },
      { text: "Siehe [[1. Mose 1#1]] dazu", matchStart: 6, matchEnd: 21, truncatedBefore: false, truncatedAfter: false },
    );
    expect(gerendert(container)).not.toContain("<span");
    expect(gerendert(container)).toBe("Siehe [[1. Mose 1#1]] dazu");
  });
});

/*
 * A folder that swamps the mentions.
 *
 * The setting „Ordner von der Erwähnungssuche ausnehmen" had existed for a
 * long time; it ships empty, and nothing told the user it was there. Measured
 * against the real vault: of 9458 scripture references found, 9356 came from a
 * OneNote import and 102 from actual study — the study pane was showing 99 %
 * noise.
 */
describe("StudyPane — Hinweis auf einen überdeckenden Ordner", () => {
  function mention(path: string) {
    return {
      file: { path: path, basename: path.split("/").pop()!.replace(/\.md$/, "") },
      sourcePath: path,
      mention: { matchText: "1Mo 49:14", line: 1 },
      snippet: { text: "…", matchStart: 0, matchEnd: 1, truncatedBefore: false, truncatedAfter: false },
    };
  }

  async function areaWith(pfade: string[]) {
    const excluded: string[] = [];
    const container = new El();
    const pane = new StudyPane(
      app,
      container as any,
      () => mergeSettings(undefined),
      { notesFor: () => [], mentionsFor: () => pfade.map(mention) } as any,
      () => "Verstext",
      () => "Verstext",
      media,
      async (folder: string) => { excluded.push(folder); },
    );
    await pane.setVerse(BIBLE_BOOKS[0], 49, 14);
    return { container, excluded };
  }

  /** The hint box, if it was drawn. */
  function box(el: El): El | null {
    if (el.cls.includes("bsc-study-uebermacht")) return el;
    for (const kind of el.children) {
      const match = box(kind);
      if (match) return match;
    }
    return null;
  }

  const fromArchive = (n: number) => Array.from({ length: n }, (_, i) => `_Archive/n${i}.md`);
  const fromNotes = (n: number) => Array.from({ length: n }, (_, i) => `Notes/n${i}.md`);

  it("nennt den Ordner und wie viel er stellt", async () => {
    const v = await areaWith([...fromArchive(18), ...fromNotes(2)]);
    const k = box(v.container);
    expect(k, "der Hinweis steht da").not.toBeNull();
    const text = k!.children.map((c) => c.text).join(" ");
    expect(text).toContain("18 von 20");
    expect(text).toContain("_Archive");
  });

  it("nimmt den Ordner aus, wenn der Knopf gedrückt wird", async () => {
    const v = await areaWith([...fromArchive(18), ...fromNotes(2)]);
    const button = box(v.container)!.children.find((c) => c.tag === "button")!;
    (button.onclick as () => void)();
    expect(v.excluded).toEqual(["_Archive"]);
  });

  it("schweigt, wenn sich die Erwähnungen verteilen", async () => {
    const v = await areaWith([...fromArchive(10), ...fromNotes(10)]);
    expect(box(v.container)).toBeNull();
  });

  it("schweigt bei wenigen Erwähnungen", async () => {
    const v = await areaWith(fromArchive(4));
    expect(box(v.container)).toBeNull();
  });
});
