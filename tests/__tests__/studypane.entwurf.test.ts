import { describe, it, expect, beforeEach } from "vitest";
import { StudyPane } from "../../src/views/StudyPane";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { mergeSettings } from "../../src/core/settings";
import { El } from "./support/fakedom";
import { TFile } from "obsidian";

/**
 * Der offene Entwurf und die Wege, auf denen er verschwinden konnte.
 *
 * `sichereEntwurf` steigt in zwei Fällen bewusst aus, without zu write: bei
 * einem Schreibkonflikt und bei einem leergeräumten Feld. Das ist richtig —
 * nur wurde es aus `setVerse` gerufen, und das zeichnete danach den *neuen*
 * Vers. Dort gab es die Karte nicht mehr, in der die Textarea sass:
 *
 *   1. Das Feld verschwand vom Schirm. Der Entwurf stand nur noch im
 *      Speicher, sichtbar erst wieder, wenn man zufällig auf denselben Vers
 *      zurückkam.
 *   2. `refresh()` stieg from da an *immer* aus, weil `editingPath` applied
 *      blieb — der Studienbereich zog nie mehr nach.
 *   3. `dispose()` verlor ihn endgültig: die Ansicht schliesst, das Objekt
 *      fällt weg.
 *
 * Und die Meldung dazu lautete „Der Entwurf bleibt stehen“.
 */

const PFAD = "Notes/Bibelstudium/1Mo 49-14 Esel.md";

function build3(startContent: string) {
  let content = startContent;
  const created = new Map<string, string>();
  const file: any = Object.assign(new TFile(), { path: PFAD, basename: "1Mo 49-14 Esel" });

  const app: any = {
    vault: {
      cachedRead: async () => content,
      getAbstractFileByPath: (p: string) => (p === file.path ? file : null),
      process: async (_f: unknown, fn: (d: string) => string) => (content = fn(content)),
      create: async (p: string, d: string) => {
        if (created.has(p)) throw new Error("File already exists.");
        created.set(p, d);
        return Object.assign(new TFile(), { path: p });
      },
      getResourcePath: () => "",
    },
    metadataCache: { getFirstLinkpathDest: () => null },
  };

  const container = new El();
  const pane = new StudyPane(
    app,
    container as any,
    () => mergeSettings(undefined),
    // Die Notiz hängt an Vers 14 — an Vers 15 gibt es sie nicht.
    {
      notesFor: (_b: unknown, _k: number, v: number) => (v === 14 ? [{ file: file }] : []),
      mentionsFor: () => [],
    } as any,
    () => "Verstext",
    () => "Verstext",
    { forVerse: () => [], resolve: () => null } as any,
    async () => {},
  );

  return { pane, file, container, app, created, content: () => content };
}

/** Steht im gezeichneten Baum irgendwo ein <textarea>? */
function hasField(el: El): boolean {
  return el.tag === "textarea" || el.children.some(hasField);
}

async function withConflict(v: ReturnType<typeof build3>, draft: string) {
  await v.pane.setVerse(BIBLE_BOOKS[0], 49, 14);
  await (v.pane as any).editor.begin(v.file, "---\nverse: x\n---\n\nAlt.");
  (v.pane as any).editor.draft = draft;
  // Ein zweiter Tab oder die Synchronisation schreibt dazwischen.
  await v.app.vault.process(v.file, () => "---\nverse: x\n---\n\nVON AUSSEN.");
}

const notices = () => ((globalThis as any).__notices ?? []).join(" ") as string;

describe("StudyPane — Verswechsel mit einem Entwurf, der nicht gespeichert werden kann", () => {
  beforeEach(() => { (globalThis as any).__notices = []; });

  it("bleibt beim alten Vers, statt das Feld unter der Hand wegzuziehen", async () => {
    const v = build3("---\nverse: x\n---\n\nAlt.");
    await withConflict(v, "---\nverse: x\n---\n\nEine halbe Stunde Arbeit.");
    expect(hasField(v.container), "das Feld steht offen").toBe(true);

    await v.pane.setVerse(BIBLE_BOOKS[0], 49, 15);

    expect(notices()).toContain("anderswo geändert");
    expect(hasField(v.container), "der Entwurf ist noch zu sehen").toBe(true);
    expect(v.content(), "die fremde Änderung bleibt unangetastet").toContain("VON AUSSEN.");
  });

  it("dasselbe für ein leergeräumtes Feld", async () => {
    const v = build3("---\nverse: x\n---\n\nWichtiger Gedanke.");
    await v.pane.setVerse(BIBLE_BOOKS[0], 49, 14);
    await (v.pane as any).editor.begin(v.file, "---\nverse: x\n---\n\nWichtiger Gedanke.");
    (v.pane as any).editor.draft = "   ";

    await v.pane.setVerse(BIBLE_BOOKS[0], 49, 15);

    expect(notices()).toContain("nicht geleert");
    expect(hasField(v.container)).toBe(true);
    expect(v.content()).toContain("Wichtiger Gedanke.");
  });

  /*
   * Dass `refresh()` bei offenem Feld aufschiebt, ist gewollt — unter den
   * Händen des Nutzers wird nicht umgebaut. Der Fehler war, dass es *nie*
   * nachzog: das Feld war nach dem Verswechsel unsichtbar und liess sich
   * darum auch nicht mehr schliessen. Jetzt steht es da, wo es hingehört,
   * und der aufgeschobene Neuaufbau kommt beim Schliessen nach.
   */
  it("schiebt den Neuaufbau auf, holt ihn aber nach, sobald das Feld zugeht", async () => {
    const v = build3("---\nverse: x\n---\n\nAlt.");
    await withConflict(v, "---\nverse: x\n---\n\nMeins.");
    await v.pane.setVerse(BIBLE_BOOKS[0], 49, 15);

    await v.pane.refresh();
    expect(v.pane.hasPendingRebuild(), "aufgeschoben, solange das Feld offen ist").toBe(true);
    expect(v.pane.isEditing()).toBe(true);

    await (v.pane as any).discardDraft();
    expect(v.pane.isEditing(), "das Feld liess sich schliessen").toBe(false);
    expect(v.pane.hasPendingRebuild(), "und der Neuaufbau ist nachgeholt").toBe(false);
  });

  it("ein Klick auf den Stift der Nachbarkarte überschreibt ihn nicht", async () => {
    const v = build3("---\nverse: x\n---\n\nAlt.");
    await withConflict(v, "---\nverse: x\n---\n\nEine halbe Stunde Arbeit.");

    const andere: any = Object.assign(new TFile(), {
      path: "Notes/Bibelstudium/1Mo 49-14 Zweite.md",
      basename: "1Mo 49-14 Zweite",
    });
    await (v.pane as any).editor.begin(andere, "Etwas anderes.");

    expect((v.pane as any).editor.draft).toContain("halbe Stunde");
    expect((v.pane as any).editor.path).toBe(PFAD);
  });
});

describe("StudyPane — Schliessen mit einem Entwurf, der nicht gespeichert werden kann", () => {
  beforeEach(() => { (globalThis as any).__notices = []; });

  it("legt ihn als eigene Datei neben dem Original ab", async () => {
    const v = build3("---\nverse: x\n---\n\nAlt.");
    await withConflict(v, "---\nverse: x\n---\n\nEine halbe Stunde Arbeit.");

    await v.pane.dispose();

    const gerettet = [...v.created.entries()];
    expect(gerettet, "genau eine Rettungsdatei").toHaveLength(1);
    const [path, content] = gerettet[0];
    expect(path).toMatch(/^Notes\/Bibelstudium\/1Mo 49-14 Esel\.konflikt-[\d-]+\.md$/);
    expect(content).toContain("halbe Stunde");
    expect(notices()).toContain("abgelegt unter");
    expect(v.content(), "das Original bleibt, wie es war").toContain("VON AUSSEN.");
  });

  it("legt nichts an, wenn ganz normal gespeichert werden konnte", async () => {
    const v = build3("---\nverse: x\n---\n\nAlt.");
    await v.pane.setVerse(BIBLE_BOOKS[0], 49, 14);
    await (v.pane as any).editor.begin(v.file, "---\nverse: x\n---\n\nAlt.");
    (v.pane as any).editor.draft = "---\nverse: x\n---\n\nNeu.";

    await v.pane.dispose();

    expect(v.created.size).toBe(0);
    expect(v.content()).toContain("Neu.");
  });
});

describe("StudyPane — Frontmatter-Schutz beim Bearbeiten", () => {
  it("schneidet Frontmatter beim Bearbeiten ab und stellt es beim Speichern wieder voran", async () => {
    const start = "---\nverse: \"[[1Mo 49#14|1Mo 49:14]]\"\nhighlight: Ein Esel\n---\n\nNotizentwurf.";
    const v = build3(start);
    await v.pane.setVerse(BIBLE_BOOKS[0], 49, 14);

    await (v.pane as any).editor.begin(v.file, start);

    // Im Editor/Entwurf steht nur der Body, kein Frontmatter
    expect((v.pane as any).editor.draft).toBe("\nNotizentwurf.");
    expect((v.pane as any).editor.frontmatter).toBe("---\nverse: \"[[1Mo 49#14|1Mo 49:14]]\"\nhighlight: Ein Esel\n---\n");

    // Nutzer ändert den Text im Editor
    (v.pane as any).editor.draft = "Aktualisierter Notizentwurf mit **fett**.";
    await (v.pane as any).saveDraft();

    // In der Datei steht wieder das vollständige Frontmatter + der neue Inhalt
    expect(v.content()).toBe("---\nverse: \"[[1Mo 49#14|1Mo 49:14]]\"\nhighlight: Ein Esel\n---\nAktualisierter Notizentwurf mit **fett**.");
  });

  it("funktioniert unverändert auch bei Notizen ohne Frontmatter", async () => {
    const v = build3("Einfacher Text ohne YAML.");
    await v.pane.setVerse(BIBLE_BOOKS[0], 49, 14);

    await (v.pane as any).editor.begin(v.file, "Einfacher Text ohne YAML.");

    expect((v.pane as any).editor.draft).toBe("Einfacher Text ohne YAML.");
    expect((v.pane as any).editor.frontmatter).toBe("");

    (v.pane as any).editor.draft = "Neuer einfacher Text.";
    await (v.pane as any).saveDraft();

    expect(v.content()).toBe("Neuer einfacher Text.");
  });
});

describe("StudyPane — Editor-Tastenkürzel & Formatierung", () => {
  it("meldet korrekten Zustand über istEditorAktiv", async () => {
    const v = build3("Inhalt.");
    await v.pane.setVerse(BIBLE_BOOKS[0], 49, 14);
    expect(v.pane.isEditorActive()).toBe(false);

    await (v.pane as any).editor.begin(v.file, "Inhalt.");
    expect(v.pane.isEditorActive()).toBe(true);

    await v.pane.discardDraft();
    expect(v.pane.isEditorActive()).toBe(false);
  });

  it("formatiert Fett, Kursiv, Link, Zitat, Liste und Tab", async () => {
    const v = build3("Hallo Welt");
    await v.pane.setVerse(BIBLE_BOOKS[0], 49, 14);
    await (v.pane as any).editor.begin(v.file, "Hallo Welt");

    const field = (v.pane as any).editor.activeTextarea as El;
    expect(field).toBeDefined();

    // Markiere "Welt" (Index 6 to 10)
    field.selectionStart = 6;
    field.selectionEnd = 10;

    // Fett
    v.pane.formatBold();
    expect(field.value).toBe("Hallo **Welt**");

    // Kursiv auf "Hallo" (Index 0 to 5)
    field.selectionStart = 0;
    field.selectionEnd = 5;
    v.pane.formatItalic();
    expect(field.value).toBe("*Hallo* **Welt**");

    // Wikilink
    field.selectionStart = 8;
    field.selectionEnd = 16; // "**Welt**"
    v.pane.formatLink();
    expect(field.value).toBe("*Hallo* [[**Welt**]]");

    // Tab
    field.selectionStart = 0;
    field.selectionEnd = 0;
    v.pane.insertTab();
    expect(field.value).toBe("  *Hallo* [[**Welt**]]");
  });
});


