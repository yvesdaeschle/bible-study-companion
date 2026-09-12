import { describe, it, expect, afterEach } from "vitest";
import { BibleReaderView } from "../../src/views/BibleReaderView";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { mergeSettings } from "../../src/core/settings";
import { El } from "./support/fakedom";
import { TFile } from "obsidian";

/**
 * Nebenläufigkeit der Adapter.
 *
 * Diese Fälle liessen sich mit dem obsidianfreien Kern allein nicht prüfen —
 * sie entstehen erst daraus, *wann* die Adapter etwas tun. Jeder from ihnen
 * hat einmal echten Schaden angerichtet.
 */

const MOSE = BIBLE_BOOKS[0];           // 1. Mose
const MATTHAEUS = BIBLE_BOOKS[39];     // Matthäus

function kapitel(text: string) { return `# X\n\n***\n\n###### 1\n${text}\n`; }

/** Die 1.-Mose-Datei liest langsam, die Matthäus-Datei schnell. */
const dateien: Record<string, { content: string; ms: number }> = {
  "Resources/Bibel/01 1. Mose/1. Mose 1.md": { content: kapitel("ALTER VERS AUS 1. MOSE"), ms: 40 },
  "Resources/Bibel/40 Matthäus/Matthäus 1.md": { content: kapitel("NEUER VERS AUS MATTHAEUS"), ms: 1 },
};

/** Sammelt die Vault-Zuhörer, damit ein Test sie auslösen kann. */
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
      const d = dateien[p.normalize("NFC")];
      if (!d) return null;
      const f = new TFile();
      f.path = p;
      return f;
    },
    cachedRead: (f: any) =>
      new Promise<string>((res) => setTimeout(() => res(dateien[f.path.normalize("NFC")].content), dateien[f.path.normalize("NFC")].ms)),
  },
  metadataCache: { getFirstLinkpathDest: () => null },
  workspace: { requestSaveLayout: () => {} },
};

const indexer: any = { countFor: () => 0, notesFor: () => [], mentionsFor: () => [], onUpdate: () => () => {} };
const media: any = { forVerse: () => [], loeseAuf: () => null };

function textImBaum(e: El): string {
  return [e.text, ...e.children.map(textImBaum)].filter(Boolean).join(" | ");
}

describe("BibleReaderView — Nebenläufigkeit", () => {
  it("ein spät zurückkommendes Kapitel überschreibt das neuere", async () => {
    const leaf: any = { app };
    const view = new BibleReaderView(leaf, () => mergeSettings(undefined), indexer, media, async () => {});
    (view as any).app = app;
    await view.onOpen();

    // Zwei Sprünge dicht hintereinander — wie zwei Klicks auf ›, oder
    // Omnibox-Eingabe während das vorige Kapitel noch lädt.
    const langsam = view.gotoPosition(MOSE, 1, null);        // liest 40 ms
    const schnell = view.gotoPosition(MATTHAEUS, 1, null);   // liest 1 ms
    await Promise.all([langsam, schnell]);

    const titel = (view as any).titleTextEl.text;
    const angezeigt = textImBaum((view as any).bodyEl);
    console.log("Titel:", titel);
    console.log("Angezeigt:", angezeigt);
    console.log("view.book:", (view as any).book.name, "chapter:", (view as any).chapter);

    expect(angezeigt).toContain("MATTHAEUS");
    expect(angezeigt).not.toContain("1. MOSE");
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
        read: (f: any) => Promise.resolve(dateien[f.path.normalize("NFC")].content),
        modify: (f: any, content: string) => {
          written.push({ path: f.path, content });
          return Promise.resolve();
        },
        process: async (f: any, fn: (d: string) => string) => {
          const updated = fn(dateien[f.path.normalize("NFC")].content);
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

    await Promise.all([view.gotoPosition(MOSE, 1, null), view.gotoPosition(MATTHAEUS, 1, null)]);
    console.log("Auf dem Bildschirm steht:", textImBaum((view as any).bodyEl));

    // Der Nutzer klickt auf Vers 1 und wählt Rot — der Vers, den er sieht.
    await (view as any).writeChange(1, (t: string) => highlightWholeVerse(t, "rot"));

    console.log("Geschrieben wurde in:", written.map((g) => g.path));
    console.log("Neuer Inhalt:", JSON.stringify(written[0]?.content));
    // Die Bedingung, um die es geht: written wird in die Datei, deren Text
    // auf dem Schirm steht — nicht in die, die zuletzt angefordert wurde.
    const angezeigt = textImBaum((view as any).bodyEl);
    const buchAufDemSchirm = angezeigt.includes("MATTHAEUS") ? "Matthäus" : "1. Mose";
    expect(
      written[0].path,
      `Auf dem Schirm steht ${buchAufDemSchirm}, geschrieben wurde in ${written[0].path}`,
    ).toContain(buchAufDemSchirm);
  });
});

/**
 * Eine zweite Bibel-Ansicht — oder ein offenes Editorfenster daneben — zog
 * den Kapiteltext nie nach: die Ansicht hörte nur auf den Indexer, und der
 * überspringt den Bibelordner ausdrücklich. Auf dem Schirm stand beliebig
 * lange ein veralteter Wortlaut, und jede Markierung darin rechnete mit
 * Positionen, die es nicht mehr gab.
 */
describe("BibleReaderView — Änderung der angezeigten Datei", () => {
  const MT_PFAD = "Resources/Bibel/40 Matthäus/Matthäus 1.md";
  const MT_URSPRUNG = dateien[MT_PFAD].content;
  afterEach(() => {
    dateien[MT_PFAD].content = MT_URSPRUNG;
  });

  async function offeneAnsicht() {
    const view = new BibleReaderView(
      { app } as any,
      () => mergeSettings(undefined),
      indexer,
      media,
      async () => {},
    );
    (view as any).app = app;
    await view.onOpen();
    await view.gotoPosition(MATTHAEUS, 1, null);
    return view;
  }

  function file(path: string): TFile {
    const f = new TFile();
    f.path = path;
    return f;
  }

  it("zeichnet neu, wenn die angezeigte Kapiteldatei sich ändert", async () => {
    const view = await offeneAnsicht();
    expect(textImBaum((view as any).bodyEl)).toContain("NEUER VERS AUS MATTHAEUS");

    dateien[MT_PFAD].content = kapitel("VON AUSSEN GEAENDERT");
    fire("modify", file(MT_PFAD));
    await new Promise((r) => setTimeout(r, 20));

    expect(textImBaum((view as any).bodyEl)).toContain("VON AUSSEN GEAENDERT");
  });

  it("lässt sich von einer fremden Datei nicht stören", async () => {
    const view = await offeneAnsicht();

    // Der Inhalt auf der Platte ändert sich, aber gemeldet wird eine ganz
    // andere Datei. Zeichnete die Ansicht trotzdem updated, stünde der neue Text
    // auf dem Schirm — er darf es nicht.
    dateien[MT_PFAD].content = kapitel("DARF NICHT ERSCHEINEN");
    fire("modify", file("Notes/irgendwas.md"));
    await new Promise((r) => setTimeout(r, 40));

    expect(textImBaum((view as any).bodyEl)).toContain("NEUER VERS AUS MATTHAEUS");
    expect(textImBaum((view as any).bodyEl)).not.toContain("DARF NICHT ERSCHEINEN");
  });
});

/**
 * Menü 1 zeigt dieselbe Farbreihe wie Menü 2 — nimmt aber etwas weg:
 * `highlightWholeVerse` baut den Vers aus reinem Text updated auf, sämtliche
 * Teilmarkierungen sind danach fort. Von aussen ist der Unterschied nicht zu
 * sehen, und rückgängig macht ihn nichts.
 */
describe("BibleReaderView — ganzen Vers markieren", () => {
  const PFAD = "Resources/Bibel/40 Matthäus/Matthäus 1.md";
  const URSPRUNG = dateien[PFAD].content;

  afterEach(() => {
    dateien[PFAD].content = URSPRUNG;
    (globalThis as any).__offeneModals = [];
  });

  function schreibenderApp() {
    return {
      vault: {
        on,
        getAbstractFileByPath: app.vault.getAbstractFileByPath,
        cachedRead: app.vault.cachedRead,
        process: async (f: any, fn: (d: string) => string) => {
          const updated = fn(dateien[f.path.normalize("NFC")].content);
          dateien[f.path.normalize("NFC")].content = updated;
          return updated;
        },
      },
      metadataCache: { getFirstLinkpathDest: () => null },
      workspace: { requestSaveLayout: () => {} },
    } as any;
  }

  async function ansicht(app2: any) {
    const view = new BibleReaderView(
      { app: app2 } as any,
      () => mergeSettings(undefined),
      indexer,
      media,
      async () => {},
    );
    (view as any).app = app2;
    await view.onOpen();
    await view.gotoPosition(MATTHAEUS, 1, null);
    return view;
  }

  const offeneModals = () => ((globalThis as any).__offeneModals ?? []) as { close(): void }[];
  const letzterKnopf = () => {
    const alle = ((globalThis as any).__knoepfe ?? []) as { text: string; klick: (() => void) | null }[];
    return alle[alle.length - 1];
  };

  it("markiert ohne Rückfrage, wenn nichts verloren geht", async () => {
    const app2 = schreibenderApp();
    const view = await ansicht(app2);

    await (view as any).markiereGanzenVers(1, "rot");

    expect(offeneModals(), "keine Rückfrage nötig").toHaveLength(0);
    expect(dateien[PFAD].content).toContain("\u{1F534}");
  });

  it("fragt erst, wenn der Vers schon Markierungen trägt", async () => {
    dateien[PFAD].content = kapitel("Ein ==\u{1F535} blaues== Stück im Vers.");
    const app2 = schreibenderApp();
    const view = await ansicht(app2);

    await (view as any).markiereGanzenVers(1, "rot");

    expect(offeneModals(), "es wird gefragt").toHaveLength(1);
    expect(dateien[PFAD].content, "vor der Antwort wird nichts geschrieben").toContain(
      "==\u{1F535} blaues==",
    );
  });

  it("schreibt erst nach dem Bestätigen", async () => {
    dateien[PFAD].content = kapitel("Ein ==\u{1F535} blaues== Stück im Vers.");
    const app2 = schreibenderApp();
    const view = await ansicht(app2);

    await (view as any).markiereGanzenVers(1, "rot");
    const button = letzterKnopf();
    expect(button.text).toBe("Ersetzen");
    button.klick?.();
    await new Promise((r) => setTimeout(r, 20));

    expect(dateien[PFAD].content).toContain("\u{1F534}");
    expect(dateien[PFAD].content).not.toContain("\u{1F535}");
  });

  /*
   * Zwischen der Frage und dem Schreiben liegt beliebig viel Zeit: die
   * Synchronisation kann den Vers ändern, während die Rückfrage offensteht.
   * Der Wortlaut reiste über `applyToVerse` mit — die *Zahl* in der Frage tat
   * es nicht. Wer „der Vers trägt bereits eine Markierung" bestätigt hatte,
   * verlor dann drei.
   */
  it("fragt noch einmal, wenn inzwischen mehr Markierungen dazugekommen sind", async () => {
    dateien[PFAD].content = kapitel("Ein ==\u{1F535} blaues== Stück im Vers.");
    const app2 = schreibenderApp();
    const view = await ansicht(app2);

    await (view as any).markiereGanzenVers(1, "rot");
    expect(offeneModals(), "einmal gefragt").toHaveLength(1);

    // Die Synchronisation legt zwei weitere Markierungen dazu, und die Ansicht
    // zieht nach — genau das tut der modify-Zuhörer.
    dateien[PFAD].content = kapitel(
      "Ein ==\u{1F535} blaues== und ==\u{1F7E2} grünes== und ==\u{1F7E1} gelbes== Stück.",
    );
    await (view as any).drawChapter({ behaltePosition: true });

    const button = letzterKnopf();
    expect(button.text).toBe("Ersetzen");
    button.klick?.();
    await new Promise((r) => setTimeout(r, 20));

    expect(dateien[PFAD].content, "nicht geschrieben, sondern neu gefragt").toContain(
      "==\u{1F7E2} grünes==",
    );
    expect(offeneModals(), "die neue Rückfrage steht offen").toHaveLength(1);
  });

  it("schreibt weiterhin, wenn inzwischen weniger geworden sind", async () => {
    dateien[PFAD].content = kapitel(
      "Ein ==\u{1F535} blaues== und ==\u{1F7E2} grünes== Stück im Vers.",
    );
    const app2 = schreibenderApp();
    const view = await ansicht(app2);

    await (view as any).markiereGanzenVers(1, "rot");
    dateien[PFAD].content = kapitel("Ein ==\u{1F535} blaues== Stück im Vers.");
    await (view as any).drawChapter({ behaltePosition: true });

    letzterKnopf().klick?.();
    await new Promise((r) => setTimeout(r, 20));

    expect(dateien[PFAD].content, "die Zustimmung deckt weniger mit ab").toContain("\u{1F534}");
  });

  it("lässt beim Abbrechen alles stehen", async () => {
    dateien[PFAD].content = kapitel("Ein ==\u{1F535} blaues== Stück im Vers.");
    const app2 = schreibenderApp();
    const view = await ansicht(app2);

    await (view as any).markiereGanzenVers(1, "rot");
    offeneModals()[0].close();
    await new Promise((r) => setTimeout(r, 20));

    expect(dateien[PFAD].content).toContain("==\u{1F535} blaues==");
    expect(dateien[PFAD].content).not.toContain("\u{1F534}");
  });
});


/*
 * Woran das Auswahlmenü hängt.
 *
 * Es hing allein an `mouseup` am Verstext. Auf dem Telefon gibt es das beim
 * Markieren nicht: dort wird mit langem Druck ausgewählt und dann an zwei
 * Griffen gezogen, die Griffe gehören dem Betriebssystem, und das Loslassen
 * erreicht die Seite nicht als Mausereignis. Gemeldet wird ausschliesslich
 * `selectionchange` am Dokument.
 *
 * Ergebnis: auf Mobilgeräten erschien Menü 2 nie — Markieren aus der Auswahl,
 * „Notiz aus Auswahl“ und „Mit Quellenangabe kopieren“ waren dort schlicht
 * nicht erreichbar. Aufgefallen ist es nicht, weil beim Entwickeln niemand
 * mit dem Finger highlighted.
 */
describe("BibleReaderView — woran die Textauswahl hängt", () => {
  async function offen() {
    const view = new BibleReaderView(
      { app } as any,
      () => mergeSettings(undefined),
      indexer,
      media,
      async () => {},
    );
    (view as any).app = app;
    await view.onOpen();
    await view.gotoPosition(MATTHAEUS, 1, null);
    return view;
  }

  it("hört auf mouseup am Verstext und auf selectionchange am Dokument", async () => {
    const view = await offen();
    const angemeldet = (view as any).domEreignisse as { target: unknown; typ: string }[];
    const typen = angemeldet.map((e) => e.typ);

    expect(typen, "der Weg mit der Maus").toContain("mouseup");
    expect(typen, "der Weg mit dem Finger").toContain("selectionchange");

    // Und jeweils am richtigen Ziel: der Verstext für die Maus, das Dokument
    // für die Auswahl — `selectionchange` feuert nur dort.
    const mouseup = angemeldet.find((e) => e.typ === "mouseup");
    const selection = angemeldet.find((e) => e.typ === "selectionchange");
    expect(mouseup?.target).toBe((view as any).bodyEl);
    expect(selection?.target).toBe((view as any).contentEl.ownerDocument);

    await view.onClose();
  });

  it("legt den entprellten Blick beim Schliessen wieder ab", async () => {
    const view = await offen();

    // Wie ein Ziehen an den Auswahlgriffen: mehrfach gemeldet, einmal geprüft.
    const selection = ((view as any).domEreignisse as { typ: string; target: unknown }[]).find(
      (e) => e.typ === "selectionchange",
    );
    expect(selection).toBeDefined();

    await view.onClose();
    expect((view as any).selectionPending, "kein Zeitgeber bleibt liegen").toBe(null);
  });
});
