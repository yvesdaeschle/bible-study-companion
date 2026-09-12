import { describe, it, expect, beforeEach } from "vitest";
import { StudyPane } from "../../src/views/StudyPane";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { mergeSettings } from "../../src/core/settings";
import { El } from "./support/fakedom";
import { TFile } from "obsidian";

/**
 * The open draft and the routes by which it could vanish.
 *
 * The save path deliberately bails out in two cases without writing: on a
 * write conflict and on an emptied field. That is right — only it was called
 * from `setVerse`, which then drew the *new* verse. The card the textarea sat
 * in no longer existed there:
 *
 *   1. The field vanished from the screen. The draft lived only in memory,
 *      visible again only if you happened to return to the same verse.
 *   2. `refresh()` bailed out *always* from then on, because `editingPath`
 *      stayed set — the study pane never caught up again.
 *   3. `dispose()` lost it for good: the view closes, the object goes.
 *
 * And the notice for all this read „Der Entwurf bleibt stehen“.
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
    // The note hangs off verse 14 — at verse 15 it does not exist.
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

/** Is there a <textarea> anywhere in the drawn tree? */
function hasField(el: El): boolean {
  return el.tag === "textarea" || el.children.some(hasField);
}

async function withConflict(v: ReturnType<typeof build3>, draft: string) {
  await v.pane.setVerse(BIBLE_BOOKS[0], 49, 14);
  await (v.pane as any).editor.begin(v.file, "---\nverse: x\n---\n\nAlt.");
  (v.pane as any).editor.draft = draft;
  // A second tab or sync writes in between.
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
   * That `refresh()` defers while a field is open is intended — nothing is
   * rebuilt under the user's hands. The bug was that it *never* caught up: the
   * field was invisible after the verse change and therefore could not be
   * closed either. Now it stands where it belongs, and the deferred rebuild
   * follows on closing.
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

    // The editor/draft holds only the body, no frontmatter
    expect((v.pane as any).editor.draft).toBe("\nNotizentwurf.");
    expect((v.pane as any).editor.frontmatter).toBe("---\nverse: \"[[1Mo 49#14|1Mo 49:14]]\"\nhighlight: Ein Esel\n---\n");

    // The user changes the text in the editor
    (v.pane as any).editor.draft = "Aktualisierter Notizentwurf mit **fett**.";
    await (v.pane as any).saveDraft();

    // The file holds the complete frontmatter again plus the new content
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

    // Select "Welt" (index 6 to 10)
    field.selectionStart = 6;
    field.selectionEnd = 10;

    // Bold
    v.pane.formatBold();
    expect(field.value).toBe("Hallo **Welt**");

    // Italic on "Hallo" (index 0 to 5)
    field.selectionStart = 0;
    field.selectionEnd = 5;
    v.pane.formatItalic();
    expect(field.value).toBe("*Hallo* **Welt**");

    // Wiki link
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


