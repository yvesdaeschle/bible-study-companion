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
 * sie entstehen erst daraus, *wann* die Adapter etwas tun. Jeder von ihnen
 * hat einmal echten Schaden angerichtet.
 */

const MOSE = BIBLE_BOOKS[0];           // 1. Mose
const MATTHAEUS = BIBLE_BOOKS[39];     // Matthäus

function kapitel(text: string) { return `# X\n\n***\n\n###### 1\n${text}\n`; }

/** Die 1.-Mose-Datei liest langsam, die Matthäus-Datei schnell. */
const dateien: Record<string, { inhalt: string; ms: number }> = {
  "Resources/Bibel/01 1. Mose/1. Mose 1.md": { inhalt: kapitel("ALTER VERS AUS 1. MOSE"), ms: 40 },
  "Resources/Bibel/40 Matthäus/Matthäus 1.md": { inhalt: kapitel("NEUER VERS AUS MATTHAEUS"), ms: 1 },
};

/** Sammelt die Vault-Zuhörer, damit ein Test sie auslösen kann. */
const zuhoerer: Record<string, ((...a: any[]) => void)[]> = {};
function on(name: string, fn: (...a: any[]) => void) {
  (zuhoerer[name] ??= []).push(fn);
  return {};
}
function feuere(name: string, ...args: unknown[]) {
  for (const fn of zuhoerer[name] ?? []) fn(...args);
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
      new Promise<string>((res) => setTimeout(() => res(dateien[f.path.normalize("NFC")].inhalt), dateien[f.path.normalize("NFC")].ms)),
  },
  metadataCache: { getFirstLinkpathDest: () => null },
  workspace: { requestSaveLayout: () => {} },
};

const indexer: any = { countFor: () => 0, notesFor: () => [], mentionsFor: () => [], onUpdate: () => () => {} };
const medien: any = { forVerse: () => [], loeseAuf: () => null };

function textImBaum(e: El): string {
  return [e.text, ...e.children.map(textImBaum)].filter(Boolean).join(" | ");
}

describe("BibleReaderView — Nebenläufigkeit", () => {
  it("ein spät zurückkommendes Kapitel überschreibt das neuere", async () => {
    const leaf: any = { app };
    const view = new BibleReaderView(leaf, () => mergeSettings(undefined), indexer, medien, async () => {});
    (view as any).app = app;
    await view.onOpen();

    // Zwei Sprünge dicht hintereinander — wie zwei Klicks auf ›, oder
    // Omnibox-Eingabe während das vorige Kapitel noch lädt.
    const langsam = view.gotoPosition(MOSE, 1, null);        // liest 40 ms
    const schnell = view.gotoPosition(MATTHAEUS, 1, null);   // liest 1 ms
    await Promise.all([langsam, schnell]);

    const titel = (view as any).titelTextEl.text;
    const angezeigt = textImBaum((view as any).inhaltEl);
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
    const geschrieben: { pfad: string; inhalt: string }[] = [];
    const app2: any = {
      vault: {
        on,
        getAbstractFileByPath: app.vault.getAbstractFileByPath,
        cachedRead: app.vault.cachedRead,
        read: (f: any) => Promise.resolve(dateien[f.path.normalize("NFC")].inhalt),
        modify: (f: any, inhalt: string) => {
          geschrieben.push({ pfad: f.path, inhalt });
          return Promise.resolve();
        },
        process: async (f: any, fn: (d: string) => string) => {
          const neu = fn(dateien[f.path.normalize("NFC")].inhalt);
          geschrieben.push({ pfad: f.path, inhalt: neu });
          return neu;
        },
      },
      metadataCache: { getFirstLinkpathDest: () => null },
      workspace: { requestSaveLayout: () => {} },
    };
    const view = new BibleReaderView(
      { app: app2 } as any,
      () => mergeSettings(undefined),
      indexer,
      medien,
      async () => {},
    );
    (view as any).app = app2;
    await view.onOpen();

    await Promise.all([view.gotoPosition(MOSE, 1, null), view.gotoPosition(MATTHAEUS, 1, null)]);
    console.log("Auf dem Bildschirm steht:", textImBaum((view as any).inhaltEl));

    // Der Nutzer klickt auf Vers 1 und wählt Rot — der Vers, den er sieht.
    await (view as any).schreibeAenderung(1, (t: string) => highlightWholeVerse(t, "rot"));

    console.log("Geschrieben wurde in:", geschrieben.map((g) => g.pfad));
    console.log("Neuer Inhalt:", JSON.stringify(geschrieben[0]?.inhalt));
    // Die Bedingung, um die es geht: geschrieben wird in die Datei, deren Text
    // auf dem Schirm steht — nicht in die, die zuletzt angefordert wurde.
    const angezeigt = textImBaum((view as any).inhaltEl);
    const buchAufDemSchirm = angezeigt.includes("MATTHAEUS") ? "Matthäus" : "1. Mose";
    expect(
      geschrieben[0].pfad,
      `Auf dem Schirm steht ${buchAufDemSchirm}, geschrieben wurde in ${geschrieben[0].pfad}`,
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
  const MT_URSPRUNG = dateien[MT_PFAD].inhalt;
  afterEach(() => {
    dateien[MT_PFAD].inhalt = MT_URSPRUNG;
  });

  async function offeneAnsicht() {
    const view = new BibleReaderView(
      { app } as any,
      () => mergeSettings(undefined),
      indexer,
      medien,
      async () => {},
    );
    (view as any).app = app;
    await view.onOpen();
    await view.gotoPosition(MATTHAEUS, 1, null);
    return view;
  }

  function datei(pfad: string): TFile {
    const f = new TFile();
    f.path = pfad;
    return f;
  }

  it("zeichnet neu, wenn die angezeigte Kapiteldatei sich ändert", async () => {
    const view = await offeneAnsicht();
    expect(textImBaum((view as any).inhaltEl)).toContain("NEUER VERS AUS MATTHAEUS");

    dateien[MT_PFAD].inhalt = kapitel("VON AUSSEN GEAENDERT");
    feuere("modify", datei(MT_PFAD));
    await new Promise((r) => setTimeout(r, 20));

    expect(textImBaum((view as any).inhaltEl)).toContain("VON AUSSEN GEAENDERT");
  });

  it("lässt sich von einer fremden Datei nicht stören", async () => {
    const view = await offeneAnsicht();

    // Der Inhalt auf der Platte ändert sich, aber gemeldet wird eine ganz
    // andere Datei. Zeichnete die Ansicht trotzdem neu, stünde der neue Text
    // auf dem Schirm — er darf es nicht.
    dateien[MT_PFAD].inhalt = kapitel("DARF NICHT ERSCHEINEN");
    feuere("modify", datei("Notes/irgendwas.md"));
    await new Promise((r) => setTimeout(r, 40));

    expect(textImBaum((view as any).inhaltEl)).toContain("NEUER VERS AUS MATTHAEUS");
    expect(textImBaum((view as any).inhaltEl)).not.toContain("DARF NICHT ERSCHEINEN");
  });
});

/**
 * Menü 1 zeigt dieselbe Farbreihe wie Menü 2 — nimmt aber etwas weg:
 * `highlightWholeVerse` baut den Vers aus reinem Text neu auf, sämtliche
 * Teilmarkierungen sind danach fort. Von aussen ist der Unterschied nicht zu
 * sehen, und rückgängig macht ihn nichts.
 */
describe("BibleReaderView — ganzen Vers markieren", () => {
  const PFAD = "Resources/Bibel/40 Matthäus/Matthäus 1.md";
  const URSPRUNG = dateien[PFAD].inhalt;

  afterEach(() => {
    dateien[PFAD].inhalt = URSPRUNG;
    (globalThis as any).__offeneModals = [];
  });

  function schreibenderApp() {
    return {
      vault: {
        on,
        getAbstractFileByPath: app.vault.getAbstractFileByPath,
        cachedRead: app.vault.cachedRead,
        process: async (f: any, fn: (d: string) => string) => {
          const neu = fn(dateien[f.path.normalize("NFC")].inhalt);
          dateien[f.path.normalize("NFC")].inhalt = neu;
          return neu;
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
      medien,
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
    expect(dateien[PFAD].inhalt).toContain("\u{1F534}");
  });

  it("fragt erst, wenn der Vers schon Markierungen trägt", async () => {
    dateien[PFAD].inhalt = kapitel("Ein ==\u{1F535} blaues== Stück im Vers.");
    const app2 = schreibenderApp();
    const view = await ansicht(app2);

    await (view as any).markiereGanzenVers(1, "rot");

    expect(offeneModals(), "es wird gefragt").toHaveLength(1);
    expect(dateien[PFAD].inhalt, "vor der Antwort wird nichts geschrieben").toContain(
      "==\u{1F535} blaues==",
    );
  });

  it("schreibt erst nach dem Bestätigen", async () => {
    dateien[PFAD].inhalt = kapitel("Ein ==\u{1F535} blaues== Stück im Vers.");
    const app2 = schreibenderApp();
    const view = await ansicht(app2);

    await (view as any).markiereGanzenVers(1, "rot");
    const knopf = letzterKnopf();
    expect(knopf.text).toBe("Ersetzen");
    knopf.klick?.();
    await new Promise((r) => setTimeout(r, 20));

    expect(dateien[PFAD].inhalt).toContain("\u{1F534}");
    expect(dateien[PFAD].inhalt).not.toContain("\u{1F535}");
  });

  /*
   * Zwischen der Frage und dem Schreiben liegt beliebig viel Zeit: die
   * Synchronisation kann den Vers ändern, während die Rückfrage offensteht.
   * Der Wortlaut reiste über `applyToVerse` mit — die *Zahl* in der Frage tat
   * es nicht. Wer „der Vers trägt bereits eine Markierung" bestätigt hatte,
   * verlor dann drei.
   */
  it("fragt noch einmal, wenn inzwischen mehr Markierungen dazugekommen sind", async () => {
    dateien[PFAD].inhalt = kapitel("Ein ==\u{1F535} blaues== Stück im Vers.");
    const app2 = schreibenderApp();
    const view = await ansicht(app2);

    await (view as any).markiereGanzenVers(1, "rot");
    expect(offeneModals(), "einmal gefragt").toHaveLength(1);

    // Die Synchronisation legt zwei weitere Markierungen dazu, und die Ansicht
    // zieht nach — genau das tut der modify-Zuhörer.
    dateien[PFAD].inhalt = kapitel(
      "Ein ==\u{1F535} blaues== und ==\u{1F7E2} grünes== und ==\u{1F7E1} gelbes== Stück.",
    );
    await (view as any).zeichneKapitel({ behaltePosition: true });

    const knopf = letzterKnopf();
    expect(knopf.text).toBe("Ersetzen");
    knopf.klick?.();
    await new Promise((r) => setTimeout(r, 20));

    expect(dateien[PFAD].inhalt, "nicht geschrieben, sondern neu gefragt").toContain(
      "==\u{1F7E2} grünes==",
    );
    expect(offeneModals(), "die neue Rückfrage steht offen").toHaveLength(1);
  });

  it("schreibt weiterhin, wenn inzwischen weniger geworden sind", async () => {
    dateien[PFAD].inhalt = kapitel(
      "Ein ==\u{1F535} blaues== und ==\u{1F7E2} grünes== Stück im Vers.",
    );
    const app2 = schreibenderApp();
    const view = await ansicht(app2);

    await (view as any).markiereGanzenVers(1, "rot");
    dateien[PFAD].inhalt = kapitel("Ein ==\u{1F535} blaues== Stück im Vers.");
    await (view as any).zeichneKapitel({ behaltePosition: true });

    letzterKnopf().klick?.();
    await new Promise((r) => setTimeout(r, 20));

    expect(dateien[PFAD].inhalt, "die Zustimmung deckt weniger mit ab").toContain("\u{1F534}");
  });

  it("lässt beim Abbrechen alles stehen", async () => {
    dateien[PFAD].inhalt = kapitel("Ein ==\u{1F535} blaues== Stück im Vers.");
    const app2 = schreibenderApp();
    const view = await ansicht(app2);

    await (view as any).markiereGanzenVers(1, "rot");
    offeneModals()[0].close();
    await new Promise((r) => setTimeout(r, 20));

    expect(dateien[PFAD].inhalt).toContain("==\u{1F535} blaues==");
    expect(dateien[PFAD].inhalt).not.toContain("\u{1F534}");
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
 * mit dem Finger markiert.
 */
describe("BibleReaderView — woran die Textauswahl hängt", () => {
  async function offen() {
    const view = new BibleReaderView(
      { app } as any,
      () => mergeSettings(undefined),
      indexer,
      medien,
      async () => {},
    );
    (view as any).app = app;
    await view.onOpen();
    await view.gotoPosition(MATTHAEUS, 1, null);
    return view;
  }

  it("hört auf mouseup am Verstext und auf selectionchange am Dokument", async () => {
    const view = await offen();
    const angemeldet = (view as any).domEreignisse as { ziel: unknown; typ: string }[];
    const typen = angemeldet.map((e) => e.typ);

    expect(typen, "der Weg mit der Maus").toContain("mouseup");
    expect(typen, "der Weg mit dem Finger").toContain("selectionchange");

    // Und jeweils am richtigen Ziel: der Verstext für die Maus, das Dokument
    // für die Auswahl — `selectionchange` feuert nur dort.
    const mouseup = angemeldet.find((e) => e.typ === "mouseup");
    const auswahl = angemeldet.find((e) => e.typ === "selectionchange");
    expect(mouseup?.ziel).toBe((view as any).inhaltEl);
    expect(auswahl?.ziel).toBe((view as any).contentEl.ownerDocument);

    await view.onClose();
  });

  it("legt den entprellten Blick beim Schliessen wieder ab", async () => {
    const view = await offen();

    // Wie ein Ziehen an den Auswahlgriffen: mehrfach gemeldet, einmal geprüft.
    const auswahl = ((view as any).domEreignisse as { typ: string; ziel: unknown }[]).find(
      (e) => e.typ === "selectionchange",
    );
    expect(auswahl).toBeDefined();

    await view.onClose();
    expect((view as any).auswahlWartet, "kein Zeitgeber bleibt liegen").toBe(null);
  });
});
