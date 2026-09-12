import { describe, it, expect } from "vitest";
import {
  versMenue,
  auswahlMenue,
  markierungsMenue,
  zitatMitQuelle,
  type PopoverEntry,
} from "../../src/core/menus";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import type { HighlightColor, ScriptureRef } from "../../src/core/types";

/**
 * Über diese drei Menüs läuft der gesamte Schreibpfad des Plugins — und sie
 * waren, solange sie mitten in `BibleReaderView` standen, from keinem Test
 * angesehen worden. Was ein Menü anbietet, in welcher Reihenfolge und was
 * beim Kopieren herauskommt, ist eine Entscheidung; hier steht sie.
 */

const MOSE = BIBLE_BOOKS[0];
const STELLE: ScriptureRef = { book: MOSE, chapter: 49, startVerse: 14, endVerse: 14 };

/** Beschriftungen und Trenner in Reihenfolge — so sieht der Nutzer das Menü. */
function aufbau(entries: PopoverEntry[]): string[] {
  return entries.map((e) =>
    e.kind === "divider" ? "—" : e.kind === "colors" ? "[Farben]" : e.label,
  );
}

function farbeintrag(entries: PopoverEntry[]) {
  const match = entries.find((e) => e.kind === "colors");
  if (!match || match.kind !== "colors") throw new Error("kein Farbeintrag");
  return match;
}

function button(entries: PopoverEntry[], label: string) {
  const match = entries.find((e) => e.kind === "icon" && e.label === label);
  if (!match || match.kind !== "icon") throw new Error(`kein Knopf „${label}“`);
  return match;
}

describe("versMenue — Klick auf die Versnummer", () => {
  function build(log: string[] = []) {
    return {
      log,
      entries: versMenue({
        reference: STELLE,
        language: "de",
        notizAnlegen: () => log.push("notiz"),
        mediumAnhaengen: () => log.push("medium"),
        openExternal: (url) => log.push(`extern:${url}`),
        copyToClipboard: (text, meldung) => log.push(`kopiere:${text}|${meldung}`),
        faerbeVers: (color) => log.push(`vers:${color}`),
      }),
    };
  }

  it("bietet die fünf Aktionen und danach die Farben", () => {
    expect(aufbau(build().entries)).toEqual([
      "Notiz zum Vers",
      "Datei oder Bild anhängen",
      "In JW Library öffnen",
      "Auf wol.jw.org öffnen",
      "Link kopieren",
      "—",
      "[Farben]",
    ]);
  });

  it("kopiert denselben Link, den auch das Quick-Insert-Modal einfügt", () => {
    const { log, entries } = build();
    button(entries, "Link kopieren").run();

    expect(log[0]).toBe(
      "kopiere:[[1. Mose 49#14|1Mo 49:14]]|Kopiert: [[1. Mose 49#14|1Mo 49:14]]",
    );
  });

  it("baut die beiden externen Verweise aus der Stelle", () => {
    const { log, entries } = build();
    button(entries, "In JW Library öffnen").run();
    button(entries, "Auf wol.jw.org öffnen").run();

    expect(log[0]).toBe("extern:jwlibrary:///finder?bible=01049014&wtlocale=X");
    expect(log[1]).toContain("wol.jw.org");
    expect(log[1]).toContain("#study=discover&v=1:49:14");
  });

  it("folgt der eingestellten Sprache", () => {
    const log: string[] = [];
    const entries = versMenue({
      reference: STELLE,
      language: "en",
      notizAnlegen: () => {},
      mediumAnhaengen: () => {},
      openExternal: (url) => log.push(url),
      copyToClipboard: () => {},
      faerbeVers: () => {},
    });
    button(entries, "In JW Library öffnen").run();

    expect(log[0]).toContain("wtlocale=E");
  });

  it("markiert ohne vorgewählte Farbe — der Vers hat noch keine", () => {
    expect(farbeintrag(build().entries).active).toBeUndefined();
  });

  it("reicht die gewählte Farbe weiter", () => {
    const { log, entries } = build();
    farbeintrag(entries).run("gruen");
    expect(log).toEqual(["vers:gruen"]);
  });
});

describe("auswahlMenue — Text im Vers ausgewählt", () => {
  function build(selection = "ein Esel mit starken Knochen") {
    const log: string[] = [];
    return {
      log,
      entries: auswahlMenue({
        reference: STELLE,
        language: "de",
        selection,
        faerbeAuswahl: (color) => log.push(`auswahl:${color}`),
        notizAusAuswahl: () => log.push("notiz"),
        copyToClipboard: (text, meldung) => log.push(`kopiere:${text}|${meldung}`),
      }),
    };
  }

  it("stellt die Farben voran — das ist, was man mit einer Auswahl will", () => {
    expect(aufbau(build().entries)).toEqual([
      "[Farben]",
      "—",
      "Notiz aus Auswahl",
      "Mit Quellenangabe kopieren",
    ]);
  });

  it("kopiert den Ausschnitt mit Quellenangabe und Übersetzungskürzel", () => {
    const { log, entries } = build();
    button(entries, "Mit Quellenangabe kopieren").run();

    expect(log[0]).toBe(
      "kopiere:„ein Esel mit starken Knochen“ — 1. Mose 49:14 (NWÜ)|Mit Quellenangabe kopiert.",
    );
  });

  it("markiert nichts vor, denn die Auswahl trägt noch keine Farbe", () => {
    expect(farbeintrag(build().entries).active).toBeUndefined();
  });
});

describe("markierungsMenue — Klick auf eine bestehende Markierung", () => {
  function build(current: HighlightColor = "blau") {
    const log: string[] = [];
    return {
      log,
      entries: markierungsMenue({
        aktuelleFarbe: current,
        faerbeMarkierung: (color) => log.push(`faerbe:${color}`),
        notizZurMarkierung: () => log.push("notiz"),
        entferneMarkierung: () => log.push("entferne"),
      }),
    };
  }

  it("zeigt Farben, Notiz und Entfernen", () => {
    expect(aufbau(build().entries)).toEqual([
      "[Farben]",
      "—",
      "Notiz zur Markierung",
      "Markierung entfernen",
    ]);
  });

  it("hebt die Farbe hervor, die die Markierung gerade hat", () => {
    expect(farbeintrag(build("lila").entries).active).toBe("lila");
  });

  it("kennzeichnet das Entfernen als gefährlich", () => {
    expect(button(build().entries, "Markierung entfernen").danger).toBe(true);
    expect(button(build().entries, "Notiz zur Markierung").danger).toBeUndefined();
  });

  it("schreibt nicht, wenn dieselbe Farbe noch einmal gewählt wird", () => {
    // Ein Schreibvorgang ohne Änderung wäre einer zu viel in einer Bibeldatei.
    const { log, entries } = build("blau");
    farbeintrag(entries).run("blau");
    expect(log).toEqual([]);
  });

  it("schreibt bei jeder anderen Farbe", () => {
    const { log, entries } = build("blau");
    farbeintrag(entries).run("rot");
    expect(log).toEqual(["faerbe:rot"]);
  });
});

describe("zitatMitQuelle", () => {
  it("setzt deutsche Anführungszeichen und die Quelle dahinter", () => {
    expect(zitatMitQuelle("ein Esel", STELLE, "de")).toBe("„ein Esel“ — 1. Mose 49:14 (NWÜ)");
  });

  it("schreibt einen Bereich in der Schreibweise der Publikationen aus", () => {
    const area: ScriptureRef = { book: MOSE, chapter: 49, startVerse: 14, endVerse: 15 };
    expect(zitatMitQuelle("x", area, "de")).toContain("1. Mose 49:14, 15");
  });

  it("folgt der Sprache", () => {
    expect(zitatMitQuelle("a donkey", STELLE, "en")).toContain("(NWT)");
  });
});
