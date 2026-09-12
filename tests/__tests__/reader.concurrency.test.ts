import { describe, it, expect, afterEach } from "vitest";
import { BibleReaderView } from "../../src/views/BibleReaderView";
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

const MOSE = BIBLE_BOOKS[0];           // 1. Mose
const MATTHEW = BIBLE_BOOKS[39];     // Matthäus

function chapter(text: string) { return `# X\n\n***\n\n###### 1\n${text}\n`; }

/** The 1. Mose file reads slowly, the Matthäus file quickly. */
const files: Record<string, { content: string; ms: number }> = {
  "Resources/Bibel/01 1. Mose/1. Mose 1.md": { content: chapter("ALTER VERS AUS 1. MOSE"), ms: 40 },
  "Resources/Bibel/40 Matthäus/Matthäus 1.md": { content: chapter("NEUER VERS AUS MATTHAEUS"), ms: 1 },
};

/** Collects the vault listeners so a test can fire them. */
const listeners: Record<string, ((...a: any[]) => void)[]> = {};
function on(name: string, fn: (...a: any[]) => void) {
  (listeners[name] ??= []).push(fn);
  return {};
}
function fire(name: string, ...args: unknown[]) {
  for (const fn of listeners[name] ?? []) fn(...args);
}

const app: any = {
  vault: {
    on,
    getAbstractFileByPath: (p: string) => {
      const d = files[p.normalize("NFC")];
      if (!d) return null;
      const f = new TFile();
      f.path = p;
      return f;
    },
    cachedRead: (f: any) =>
      new Promise<string>((res) => setTimeout(() => res(files[f.path.normalize("NFC")].content), files[f.path.normalize("NFC")].ms)),
  },
  metadataCache: { getFirstLinkpathDest: () => null },
  workspace: { requestSaveLayout: () => {} },
};

const indexer: any = { countFor: () => 0, notesFor: () => [], mentionsFor: () => [], onUpdate: () => () => {} };
const media: any = { forVerse: () => [], resolve: () => null };

function textInTree(e: El): string {
  return [e.text, ...e.children.map(textInTree)].filter(Boolean).join(" | ");
}

describe("BibleReaderView — Nebenläufigkeit", () => {
  it("ein spät zurückkommendes Kapitel überschreibt das neuere", async () => {
    const leaf: any = { app };
    const view = new BibleReaderView(leaf, () => mergeSettings(undefined), indexer, media, async () => {});
    (view as any).app = app;
    await view.onOpen();

    // Two jumps in quick succession — like two clicks on ›, or omnibox input
    // while the previous chapter is still loading.
    const langsam = view.gotoPosition(MOSE, 1, null);        // liest 40 ms
    const schnell = view.gotoPosition(MATTHEW, 1, null);   // liest 1 ms
    await Promise.all([langsam, schnell]);

    const title = (view as any).titleTextEl.text;
    const displayed = textInTree((view as any).bodyEl);
    console.log("Titel:", title);
    console.log("Angezeigt:", displayed);
    console.log("view.book:", (view as any).book.name, "chapter:", (view as any).chapter);

    expect(displayed).toContain("MATTHAEUS");
    expect(displayed).not.toContain("1. MOSE");
  });
});

describe("BibleReaderView — Folge der Verwechslung", () => {
  it("die Markierung landet in der Datei, die gar nicht angezeigt wird", async () => {
    const { highlightWholeVerse } = await import(
      "../../src/core/highlightOps"
    );
    const written: { path: string; content: string }[] = [];
    const app2: any = {
      vault: {
        on,
        getAbstractFileByPath: app.vault.getAbstractFileByPath,
        cachedRead: app.vault.cachedRead,
        read: (f: any) => Promise.resolve(files[f.path.normalize("NFC")].content),
        modify: (f: any, content: string) => {
          written.push({ path: f.path, content });
          return Promise.resolve();
        },
        process: async (f: any, fn: (d: string) => string) => {
          const updated = fn(files[f.path.normalize("NFC")].content);
          written.push({ path: f.path, content: updated });
          return updated;
        },
      },
      metadataCache: { getFirstLinkpathDest: () => null },
      workspace: { requestSaveLayout: () => {} },
    };
    const view = new BibleReaderView(
      { app: app2 } as any,
      () => mergeSettings(undefined),
      indexer,
      media,
      async () => {},
    );
    (view as any).app = app2;
    await view.onOpen();

    await Promise.all([view.gotoPosition(MOSE, 1, null), view.gotoPosition(MATTHEW, 1, null)]);
    console.log("Auf dem Bildschirm steht:", textInTree((view as any).bodyEl));

    // The user clicks verse 1 and picks red — the verse they can see.
    await (view as any).writeChange(1, (t: string) => highlightWholeVerse(t, "rot"));

    console.log("Geschrieben wurde in:", written.map((g) => g.path));
    console.log("Neuer Inhalt:", JSON.stringify(written[0]?.content));
    // The condition at stake: the write goes into the file whose text is on
    // screen — not into the one most recently requested.
    const displayed = textInTree((view as any).bodyEl);
    const bookOnScreen = displayed.includes("MATTHAEUS") ? "Matthäus" : "1. Mose";
    expect(
      written[0].path,
      `Auf dem Schirm steht ${bookOnScreen}, geschrieben wurde in ${written[0].path}`,
    ).toContain(bookOnScreen);
  });
});

/**
 * A second Bible view — or an editor window open beside it — never caught the
 * chapter text up: the view listened only to the indexer, and that explicitly
 * skips the Bible folder. Stale wording stayed on screen indefinitely, and
 * every highlight in it computed with positions that no longer existed.
 */
describe("BibleReaderView — Änderung der angezeigten Datei", () => {
  const MT_PFAD = "Resources/Bibel/40 Matthäus/Matthäus 1.md";
  const MT_URSPRUNG = files[MT_PFAD].content;
  afterEach(() => {
    files[MT_PFAD].content = MT_URSPRUNG;
  });

  async function openedView() {
    const view = new BibleReaderView(
      { app } as any,
      () => mergeSettings(undefined),
      indexer,
      media,
      async () => {},
    );
    (view as any).app = app;
    await view.onOpen();
    await view.gotoPosition(MATTHEW, 1, null);
    return view;
  }

  function file(path: string): TFile {
    const f = new TFile();
    f.path = path;
    return f;
  }

  it("zeichnet neu, wenn die angezeigte Kapiteldatei sich ändert", async () => {
    const view = await openedView();
    expect(textInTree((view as any).bodyEl)).toContain("NEUER VERS AUS MATTHAEUS");

    files[MT_PFAD].content = chapter("VON AUSSEN GEAENDERT");
    fire("modify", file(MT_PFAD));
    await new Promise((r) => setTimeout(r, 20));

    expect(textInTree((view as any).bodyEl)).toContain("VON AUSSEN GEAENDERT");
  });

  it("lässt sich von einer fremden Datei nicht stören", async () => {
    const view = await openedView();

    // The content on disk changes, but a completely different file is
    // reported. If the view redrew anyway, the new text would be on screen —
    // it must not be.
    files[MT_PFAD].content = chapter("DARF NICHT ERSCHEINEN");
    fire("modify", file("Notes/irgendwas.md"));
    await new Promise((r) => setTimeout(r, 40));

    expect(textInTree((view as any).bodyEl)).toContain("NEUER VERS AUS MATTHAEUS");
    expect(textInTree((view as any).bodyEl)).not.toContain("DARF NICHT ERSCHEINEN");
  });
});

/**
 * Menu 1 shows the same row of colours as menu 2 — but takes something away:
 * `highlightWholeVerse` rebuilds the verse from plain text, and every partial
 * highlight is gone afterwards. From outside the difference is invisible, and
 * nothing undoes it.
 */
describe("BibleReaderView — ganzen Vers markieren", () => {
  const PFAD = "Resources/Bibel/40 Matthäus/Matthäus 1.md";
  const URSPRUNG = files[PFAD].content;

  afterEach(() => {
    files[PFAD].content = URSPRUNG;
    (globalThis as any).__openModals = [];
  });

  function writingApp() {
    return {
      vault: {
        on,
        getAbstractFileByPath: app.vault.getAbstractFileByPath,
        cachedRead: app.vault.cachedRead,
        process: async (f: any, fn: (d: string) => string) => {
          const updated = fn(files[f.path.normalize("NFC")].content);
          files[f.path.normalize("NFC")].content = updated;
          return updated;
        },
      },
      metadataCache: { getFirstLinkpathDest: () => null },
      workspace: { requestSaveLayout: () => {} },
    } as any;
  }

  async function openView(app2: any) {
    const view = new BibleReaderView(
      { app: app2 } as any,
      () => mergeSettings(undefined),
      indexer,
      media,
      async () => {},
    );
    (view as any).app = app2;
    await view.onOpen();
    await view.gotoPosition(MATTHEW, 1, null);
    return view;
  }

  const openModals = () => ((globalThis as any).__openModals ?? []) as { close(): void }[];
  const lastButton = () => {
    const all = ((globalThis as any).__buttons ?? []) as { text: string; klick: (() => void) | null }[];
    return all[all.length - 1];
  };

  it("markiert ohne Rückfrage, wenn nichts verloren geht", async () => {
    const app2 = writingApp();
    const view = await openView(app2);

    await (view as any).highlightWholeVerseCmd(1, "rot");

    expect(openModals(), "keine Rückfrage nötig").toHaveLength(0);
    expect(files[PFAD].content).toContain("\u{1F534}");
  });

  it("fragt erst, wenn der Vers schon Markierungen trägt", async () => {
    files[PFAD].content = chapter("Ein ==\u{1F535} blaues== Stück im Vers.");
    const app2 = writingApp();
    const view = await openView(app2);

    await (view as any).highlightWholeVerseCmd(1, "rot");

    expect(openModals(), "es wird gefragt").toHaveLength(1);
    expect(files[PFAD].content, "vor der Antwort wird nichts geschrieben").toContain(
      "==\u{1F535} blaues==",
    );
  });

  it("schreibt erst nach dem Bestätigen", async () => {
    files[PFAD].content = chapter("Ein ==\u{1F535} blaues== Stück im Vers.");
    const app2 = writingApp();
    const view = await openView(app2);

    await (view as any).highlightWholeVerseCmd(1, "rot");
    const button = lastButton();
    expect(button.text).toBe("Ersetzen");
    button.klick?.();
    await new Promise((r) => setTimeout(r, 20));

    expect(files[PFAD].content).toContain("\u{1F534}");
    expect(files[PFAD].content).not.toContain("\u{1F535}");
  });

  /*
   * Any amount of time passes between the question and the write: sync can
   * change the verse while the prompt is open. The wording travelled along via
   * `applyToVerse` — the *number* in the question did not. Someone who
   * confirmed „der Vers trägt bereits eine Markierung" then lost three.
   */
  it("fragt noch einmal, wenn inzwischen mehr Markierungen dazugekommen sind", async () => {
    files[PFAD].content = chapter("Ein ==\u{1F535} blaues== Stück im Vers.");
    const app2 = writingApp();
    const view = await openView(app2);

    await (view as any).highlightWholeVerseCmd(1, "rot");
    expect(openModals(), "einmal gefragt").toHaveLength(1);

    // Sync adds two more highlights, and the view catches up — which is
    // exactly what the modify listener does.
    files[PFAD].content = chapter(
      "Ein ==\u{1F535} blaues== und ==\u{1F7E2} grünes== und ==\u{1F7E1} gelbes== Stück.",
    );
    await (view as any).drawChapter({ keepPosition: true });

    const button = lastButton();
    expect(button.text).toBe("Ersetzen");
    button.klick?.();
    await new Promise((r) => setTimeout(r, 20));

    expect(files[PFAD].content, "nicht geschrieben, sondern neu gefragt").toContain(
      "==\u{1F7E2} grünes==",
    );
    expect(openModals(), "die neue Rückfrage steht offen").toHaveLength(1);
  });

  it("schreibt weiterhin, wenn inzwischen weniger geworden sind", async () => {
    files[PFAD].content = chapter(
      "Ein ==\u{1F535} blaues== und ==\u{1F7E2} grünes== Stück im Vers.",
    );
    const app2 = writingApp();
    const view = await openView(app2);

    await (view as any).highlightWholeVerseCmd(1, "rot");
    files[PFAD].content = chapter("Ein ==\u{1F535} blaues== Stück im Vers.");
    await (view as any).drawChapter({ keepPosition: true });

    lastButton().klick?.();
    await new Promise((r) => setTimeout(r, 20));

    expect(files[PFAD].content, "die Zustimmung deckt weniger mit ab").toContain("\u{1F534}");
  });

  it("lässt beim Abbrechen alles stehen", async () => {
    files[PFAD].content = chapter("Ein ==\u{1F535} blaues== Stück im Vers.");
    const app2 = writingApp();
    const view = await openView(app2);

    await (view as any).highlightWholeVerseCmd(1, "rot");
    openModals()[0].close();
    await new Promise((r) => setTimeout(r, 20));

    expect(files[PFAD].content).toContain("==\u{1F535} blaues==");
    expect(files[PFAD].content).not.toContain("\u{1F534}");
  });
});


/*
 * What the selection menu hangs on.
 *
 * It hung on `mouseup` on the verse text alone. On the phone there is no such
 * thing while selecting: there you select with a long press and then drag two
 * handles, the handles belong to the operating system, and the release does
 * not reach the page as a mouse event. Only `selectionchange` on the document
 * is reported.
 *
 * The result: menu 2 never appeared on mobile — highlighting from a selection,
 * „Notiz aus Auswahl“ and „Mit Quellenangabe kopieren“ were simply
 * unreachable. It went unnoticed because nobody selects with a finger while
 * developing.
 */
describe("BibleReaderView — woran die Textauswahl hängt", () => {
  async function openFence() {
    const view = new BibleReaderView(
      { app } as any,
      () => mergeSettings(undefined),
      indexer,
      media,
      async () => {},
    );
    (view as any).app = app;
    await view.onOpen();
    await view.gotoPosition(MATTHEW, 1, null);
    return view;
  }

  it("hört auf mouseup am Verstext und auf selectionchange am Dokument", async () => {
    const view = await openFence();
    const registered = (view as any).domEreignisse as { target: unknown; typ: string }[];
    const typen = registered.map((e) => e.typ);

    expect(typen, "der Weg mit der Maus").toContain("mouseup");
    expect(typen, "der Weg mit dem Finger").toContain("selectionchange");

    // And each on the right target: the verse text for the mouse, the document
    // for the selection — `selectionchange` only fires there.
    const mouseup = registered.find((e) => e.typ === "mouseup");
    const selection = registered.find((e) => e.typ === "selectionchange");
    expect(mouseup?.target).toBe((view as any).bodyEl);
    expect(selection?.target).toBe((view as any).contentEl.ownerDocument);

    await view.onClose();
  });

  it("legt den entprellten Blick beim Schliessen wieder ab", async () => {
    const view = await openFence();

    // Like dragging the selection handles: reported many times, checked once.
    const selection = ((view as any).domEreignisse as { typ: string; target: unknown }[]).find(
      (e) => e.typ === "selectionchange",
    );
    expect(selection).toBeDefined();

    await view.onClose();
    expect((view as any).selectionPending, "kein Zeitgeber bleibt liegen").toBe(null);
  });
});
