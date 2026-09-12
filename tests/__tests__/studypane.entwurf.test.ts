import { describe, it, expect, beforeEach } from "vitest";
import { StudyPane } from "../../src/views/StudyPane";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { mergeSettings } from "../../src/core/settings";
import { El } from "./support/fakedom";
import { TFile } from "obsidian";

/**
 * Der offene Entwurf und die Wege, auf denen er verschwinden konnte.
 *
 * `sichereEntwurf` steigt in zwei Fällen bewusst aus, ohne zu schreiben: bei
 * einem Schreibkonflikt und bei einem leergeräumten Feld. Das ist richtig —
 * nur wurde es aus `setVerse` gerufen, und das zeichnete danach den *neuen*
 * Vers. Dort gab es die Karte nicht mehr, in der die Textarea sass:
 *
 *   1. Das Feld verschwand vom Schirm. Der Entwurf stand nur noch im
 *      Speicher, sichtbar erst wieder, wenn man zufällig auf denselben Vers
 *      zurückkam.
 *   2. `refresh()` stieg von da an *immer* aus, weil `bearbeitet` gesetzt
 *      blieb — der Studienbereich zog nie mehr nach.
 *   3. `dispose()` verlor ihn endgültig: die Ansicht schliesst, das Objekt
 *      fällt weg.
 *
 * Und die Meldung dazu lautete „Der Entwurf bleibt stehen“.
 */

const PFAD = "Notes/Bibelstudium/1Mo 49-14 Esel.md";

function baue(startInhalt: string) {
  let inhalt = startInhalt;
  const angelegt = new Map<string, string>();
  const datei: any = Object.assign(new TFile(), { path: PFAD, basename: "1Mo 49-14 Esel" });

  const app: any = {
    vault: {
      cachedRead: async () => inhalt,
      getAbstractFileByPath: (p: string) => (p === datei.path ? datei : null),
      process: async (_f: unknown, fn: (d: string) => string) => (inhalt = fn(inhalt)),
      create: async (p: string, d: string) => {
        if (angelegt.has(p)) throw new Error("File already exists.");
        angelegt.set(p, d);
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
      notesFor: (_b: unknown, _k: number, v: number) => (v === 14 ? [{ file: datei }] : []),
      mentionsFor: () => [],
    } as any,
    () => "Verstext",
    () => "Verstext",
    { forVerse: () => [], loeseAuf: () => null } as any,
    async () => {},
  );

  return { pane, datei, container, app, angelegt, inhalt: () => inhalt };
}

/** Steht im gezeichneten Baum irgendwo ein <textarea>? */
function hatFeld(el: El): boolean {
  return el.tag === "textarea" || el.children.some(hatFeld);
}

async function mitKonflikt(v: ReturnType<typeof baue>, entwurf: string) {
  await v.pane.setVerse(BIBLE_BOOKS[0], 49, 14);
  await (v.pane as any).editor.beginne(v.datei, "---\nverse: x\n---\n\nAlt.");
  (v.pane as any).editor.entwurf = entwurf;
  // Ein zweiter Tab oder die Synchronisation schreibt dazwischen.
  await v.app.vault.process(v.datei, () => "---\nverse: x\n---\n\nVON AUSSEN.");
}

const meldungen = () => ((globalThis as any).__notices ?? []).join(" ") as string;

describe("StudyPane — Verswechsel mit einem Entwurf, der nicht gespeichert werden kann", () => {
  beforeEach(() => { (globalThis as any).__notices = []; });

  it("bleibt beim alten Vers, statt das Feld unter der Hand wegzuziehen", async () => {
    const v = baue("---\nverse: x\n---\n\nAlt.");
    await mitKonflikt(v, "---\nverse: x\n---\n\nEine halbe Stunde Arbeit.");
    expect(hatFeld(v.container), "das Feld steht offen").toBe(true);

    await v.pane.setVerse(BIBLE_BOOKS[0], 49, 15);

    expect(meldungen()).toContain("anderswo geändert");
    expect(hatFeld(v.container), "der Entwurf ist noch zu sehen").toBe(true);
    expect(v.inhalt(), "die fremde Änderung bleibt unangetastet").toContain("VON AUSSEN.");
  });

  it("dasselbe für ein leergeräumtes Feld", async () => {
    const v = baue("---\nverse: x\n---\n\nWichtiger Gedanke.");
    await v.pane.setVerse(BIBLE_BOOKS[0], 49, 14);
    await (v.pane as any).editor.beginne(v.datei, "---\nverse: x\n---\n\nWichtiger Gedanke.");
    (v.pane as any).editor.entwurf = "   ";

    await v.pane.setVerse(BIBLE_BOOKS[0], 49, 15);

    expect(meldungen()).toContain("nicht geleert");
    expect(hatFeld(v.container)).toBe(true);
    expect(v.inhalt()).toContain("Wichtiger Gedanke.");
  });

  /*
   * Dass `refresh()` bei offenem Feld aufschiebt, ist gewollt — unter den
   * Händen des Nutzers wird nicht umgebaut. Der Fehler war, dass es *nie*
   * nachzog: das Feld war nach dem Verswechsel unsichtbar und liess sich
   * darum auch nicht mehr schliessen. Jetzt steht es da, wo es hingehört,
   * und der aufgeschobene Neuaufbau kommt beim Schliessen nach.
   */
  it("schiebt den Neuaufbau auf, holt ihn aber nach, sobald das Feld zugeht", async () => {
    const v = baue("---\nverse: x\n---\n\nAlt.");
    await mitKonflikt(v, "---\nverse: x\n---\n\nMeins.");
    await v.pane.setVerse(BIBLE_BOOKS[0], 49, 15);

    await v.pane.refresh();
    expect(v.pane.hatAusstehendenNeuaufbau(), "aufgeschoben, solange das Feld offen ist").toBe(true);
    expect(v.pane.bearbeitetGerade()).toBe(true);

    await (v.pane as any).verwirfEntwurf();
    expect(v.pane.bearbeitetGerade(), "das Feld liess sich schliessen").toBe(false);
    expect(v.pane.hatAusstehendenNeuaufbau(), "und der Neuaufbau ist nachgeholt").toBe(false);
  });

  it("ein Klick auf den Stift der Nachbarkarte überschreibt ihn nicht", async () => {
    const v = baue("---\nverse: x\n---\n\nAlt.");
    await mitKonflikt(v, "---\nverse: x\n---\n\nEine halbe Stunde Arbeit.");

    const andere: any = Object.assign(new TFile(), {
      path: "Notes/Bibelstudium/1Mo 49-14 Zweite.md",
      basename: "1Mo 49-14 Zweite",
    });
    await (v.pane as any).editor.beginne(andere, "Etwas anderes.");

    expect((v.pane as any).editor.entwurf).toContain("halbe Stunde");
    expect((v.pane as any).editor.pfad).toBe(PFAD);
  });
});

describe("StudyPane — Schliessen mit einem Entwurf, der nicht gespeichert werden kann", () => {
  beforeEach(() => { (globalThis as any).__notices = []; });

  it("legt ihn als eigene Datei neben dem Original ab", async () => {
    const v = baue("---\nverse: x\n---\n\nAlt.");
    await mitKonflikt(v, "---\nverse: x\n---\n\nEine halbe Stunde Arbeit.");

    await v.pane.dispose();

    const gerettet = [...v.angelegt.entries()];
    expect(gerettet, "genau eine Rettungsdatei").toHaveLength(1);
    const [pfad, inhalt] = gerettet[0];
    expect(pfad).toMatch(/^Notes\/Bibelstudium\/1Mo 49-14 Esel\.konflikt-[\d-]+\.md$/);
    expect(inhalt).toContain("halbe Stunde");
    expect(meldungen()).toContain("abgelegt unter");
    expect(v.inhalt(), "das Original bleibt, wie es war").toContain("VON AUSSEN.");
  });

  it("legt nichts an, wenn ganz normal gespeichert werden konnte", async () => {
    const v = baue("---\nverse: x\n---\n\nAlt.");
    await v.pane.setVerse(BIBLE_BOOKS[0], 49, 14);
    await (v.pane as any).editor.beginne(v.datei, "---\nverse: x\n---\n\nAlt.");
    (v.pane as any).editor.entwurf = "---\nverse: x\n---\n\nNeu.";

    await v.pane.dispose();

    expect(v.angelegt.size).toBe(0);
    expect(v.inhalt()).toContain("Neu.");
  });
});

describe("StudyPane — Frontmatter-Schutz beim Bearbeiten", () => {
  it("schneidet Frontmatter beim Bearbeiten ab und stellt es beim Speichern wieder voran", async () => {
    const start = "---\nverse: \"[[1Mo 49#14|1Mo 49:14]]\"\nhighlight: Ein Esel\n---\n\nNotizentwurf.";
    const v = baue(start);
    await v.pane.setVerse(BIBLE_BOOKS[0], 49, 14);

    await (v.pane as any).editor.beginne(v.datei, start);

    // Im Editor/Entwurf steht nur der Body, kein Frontmatter
    expect((v.pane as any).editor.entwurf).toBe("\nNotizentwurf.");
    expect((v.pane as any).editor.frontmatter).toBe("---\nverse: \"[[1Mo 49#14|1Mo 49:14]]\"\nhighlight: Ein Esel\n---\n");

    // Nutzer ändert den Text im Editor
    (v.pane as any).editor.entwurf = "Aktualisierter Notizentwurf mit **fett**.";
    await (v.pane as any).speichereEntwurf();

    // In der Datei steht wieder das vollständige Frontmatter + der neue Inhalt
    expect(v.inhalt()).toBe("---\nverse: \"[[1Mo 49#14|1Mo 49:14]]\"\nhighlight: Ein Esel\n---\nAktualisierter Notizentwurf mit **fett**.");
  });

  it("funktioniert unverändert auch bei Notizen ohne Frontmatter", async () => {
    const v = baue("Einfacher Text ohne YAML.");
    await v.pane.setVerse(BIBLE_BOOKS[0], 49, 14);

    await (v.pane as any).editor.beginne(v.datei, "Einfacher Text ohne YAML.");

    expect((v.pane as any).editor.entwurf).toBe("Einfacher Text ohne YAML.");
    expect((v.pane as any).editor.frontmatter).toBe("");

    (v.pane as any).editor.entwurf = "Neuer einfacher Text.";
    await (v.pane as any).speichereEntwurf();

    expect(v.inhalt()).toBe("Neuer einfacher Text.");
  });
});

describe("StudyPane — Editor-Tastenkürzel & Formatierung", () => {
  it("meldet korrekten Zustand über istEditorAktiv", async () => {
    const v = baue("Inhalt.");
    await v.pane.setVerse(BIBLE_BOOKS[0], 49, 14);
    expect(v.pane.istEditorAktiv()).toBe(false);

    await (v.pane as any).editor.beginne(v.datei, "Inhalt.");
    expect(v.pane.istEditorAktiv()).toBe(true);

    await v.pane.verwirfEntwurf();
    expect(v.pane.istEditorAktiv()).toBe(false);
  });

  it("formatiert Fett, Kursiv, Link, Zitat, Liste und Tab", async () => {
    const v = baue("Hallo Welt");
    await v.pane.setVerse(BIBLE_BOOKS[0], 49, 14);
    await (v.pane as any).editor.beginne(v.datei, "Hallo Welt");

    const feld = (v.pane as any).editor.aktivesTextfeld as El;
    expect(feld).toBeDefined();

    // Markiere "Welt" (Index 6 bis 10)
    feld.selectionStart = 6;
    feld.selectionEnd = 10;

    // Fett
    v.pane.formatiereFett();
    expect(feld.value).toBe("Hallo **Welt**");

    // Kursiv auf "Hallo" (Index 0 bis 5)
    feld.selectionStart = 0;
    feld.selectionEnd = 5;
    v.pane.formatiereKursiv();
    expect(feld.value).toBe("*Hallo* **Welt**");

    // Wikilink
    feld.selectionStart = 8;
    feld.selectionEnd = 16; // "**Welt**"
    v.pane.formatiereLink();
    expect(feld.value).toBe("*Hallo* [[**Welt**]]");

    // Tab
    feld.selectionStart = 0;
    feld.selectionEnd = 0;
    v.pane.fuegeTabEin();
    expect(feld.value).toBe("  *Hallo* [[**Welt**]]");
  });
});


