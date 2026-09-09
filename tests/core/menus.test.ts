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
 * waren, solange sie mitten in `BibleReaderView` standen, von keinem Test
 * angesehen worden. Was ein Menü anbietet, in welcher Reihenfolge und was
 * beim Kopieren herauskommt, ist eine Entscheidung; hier steht sie.
 */

const MOSE = BIBLE_BOOKS[0];
const STELLE: ScriptureRef = { book: MOSE, chapter: 49, startVerse: 14, endVerse: 14 };

/** Beschriftungen und Trenner in Reihenfolge — so sieht der Nutzer das Menü. */
function aufbau(eintraege: PopoverEntry[]): string[] {
  return eintraege.map((e) =>
    e.kind === "divider" ? "—" : e.kind === "colors" ? "[Farben]" : e.label,
  );
}

function farbeintrag(eintraege: PopoverEntry[]) {
  const treffer = eintraege.find((e) => e.kind === "colors");
  if (!treffer || treffer.kind !== "colors") throw new Error("kein Farbeintrag");
  return treffer;
}

function knopf(eintraege: PopoverEntry[], label: string) {
  const treffer = eintraege.find((e) => e.kind === "icon" && e.label === label);
  if (!treffer || treffer.kind !== "icon") throw new Error(`kein Knopf „${label}“`);
  return treffer;
}

describe("versMenue — Klick auf die Versnummer", () => {
  function bauen(protokoll: string[] = []) {
    return {
      protokoll,
      eintraege: versMenue({
        stelle: STELLE,
        sprache: "de",
        notizAnlegen: () => protokoll.push("notiz"),
        mediumAnhaengen: () => protokoll.push("medium"),
        oeffneExtern: (url) => protokoll.push(`extern:${url}`),
        kopiere: (text, meldung) => protokoll.push(`kopiere:${text}|${meldung}`),
        faerbeVers: (farbe) => protokoll.push(`vers:${farbe}`),
      }),
    };
  }

  it("bietet die fünf Aktionen und danach die Farben", () => {
    expect(aufbau(bauen().eintraege)).toEqual([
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
    const { protokoll, eintraege } = bauen();
    knopf(eintraege, "Link kopieren").run();

    expect(protokoll[0]).toBe(
      "kopiere:[[1. Mose 49#14|1Mo 49:14]]|Kopiert: [[1. Mose 49#14|1Mo 49:14]]",
    );
  });

  it("baut die beiden externen Verweise aus der Stelle", () => {
    const { protokoll, eintraege } = bauen();
    knopf(eintraege, "In JW Library öffnen").run();
    knopf(eintraege, "Auf wol.jw.org öffnen").run();

    expect(protokoll[0]).toBe("extern:jwlibrary:///finder?bible=01049014&wtlocale=X");
    expect(protokoll[1]).toContain("wol.jw.org");
    expect(protokoll[1]).toContain("#study=discover&v=1:49:14");
  });

  it("folgt der eingestellten Sprache", () => {
    const protokoll: string[] = [];
    const eintraege = versMenue({
      stelle: STELLE,
      sprache: "en",
      notizAnlegen: () => {},
      mediumAnhaengen: () => {},
      oeffneExtern: (url) => protokoll.push(url),
      kopiere: () => {},
      faerbeVers: () => {},
    });
    knopf(eintraege, "In JW Library öffnen").run();

    expect(protokoll[0]).toContain("wtlocale=E");
  });

  it("markiert ohne vorgewählte Farbe — der Vers hat noch keine", () => {
    expect(farbeintrag(bauen().eintraege).active).toBeUndefined();
  });

  it("reicht die gewählte Farbe weiter", () => {
    const { protokoll, eintraege } = bauen();
    farbeintrag(eintraege).run("gruen");
    expect(protokoll).toEqual(["vers:gruen"]);
  });
});

describe("auswahlMenue — Text im Vers ausgewählt", () => {
  function bauen(auswahl = "ein Esel mit starken Knochen") {
    const protokoll: string[] = [];
    return {
      protokoll,
      eintraege: auswahlMenue({
        stelle: STELLE,
        sprache: "de",
        auswahl,
        faerbeAuswahl: (farbe) => protokoll.push(`auswahl:${farbe}`),
        notizAusAuswahl: () => protokoll.push("notiz"),
        kopiere: (text, meldung) => protokoll.push(`kopiere:${text}|${meldung}`),
      }),
    };
  }

  it("stellt die Farben voran — das ist, was man mit einer Auswahl will", () => {
    expect(aufbau(bauen().eintraege)).toEqual([
      "[Farben]",
      "—",
      "Notiz aus Auswahl",
      "Mit Quellenangabe kopieren",
    ]);
  });

  it("kopiert den Ausschnitt mit Quellenangabe und Übersetzungskürzel", () => {
    const { protokoll, eintraege } = bauen();
    knopf(eintraege, "Mit Quellenangabe kopieren").run();

    expect(protokoll[0]).toBe(
      "kopiere:„ein Esel mit starken Knochen“ — 1. Mose 49:14 (NWÜ)|Mit Quellenangabe kopiert.",
    );
  });

  it("markiert nichts vor, denn die Auswahl trägt noch keine Farbe", () => {
    expect(farbeintrag(bauen().eintraege).active).toBeUndefined();
  });
});

describe("markierungsMenue — Klick auf eine bestehende Markierung", () => {
  function bauen(aktuell: HighlightColor = "blau") {
    const protokoll: string[] = [];
    return {
      protokoll,
      eintraege: markierungsMenue({
        aktuelleFarbe: aktuell,
        faerbeMarkierung: (farbe) => protokoll.push(`faerbe:${farbe}`),
        notizZurMarkierung: () => protokoll.push("notiz"),
        entferneMarkierung: () => protokoll.push("entferne"),
      }),
    };
  }

  it("zeigt Farben, Notiz und Entfernen", () => {
    expect(aufbau(bauen().eintraege)).toEqual([
      "[Farben]",
      "—",
      "Notiz zur Markierung",
      "Markierung entfernen",
    ]);
  });

  it("hebt die Farbe hervor, die die Markierung gerade hat", () => {
    expect(farbeintrag(bauen("lila").eintraege).active).toBe("lila");
  });

  it("kennzeichnet das Entfernen als gefährlich", () => {
    expect(knopf(bauen().eintraege, "Markierung entfernen").danger).toBe(true);
    expect(knopf(bauen().eintraege, "Notiz zur Markierung").danger).toBeUndefined();
  });

  it("schreibt nicht, wenn dieselbe Farbe noch einmal gewählt wird", () => {
    // Ein Schreibvorgang ohne Änderung wäre einer zu viel in einer Bibeldatei.
    const { protokoll, eintraege } = bauen("blau");
    farbeintrag(eintraege).run("blau");
    expect(protokoll).toEqual([]);
  });

  it("schreibt bei jeder anderen Farbe", () => {
    const { protokoll, eintraege } = bauen("blau");
    farbeintrag(eintraege).run("rot");
    expect(protokoll).toEqual(["faerbe:rot"]);
  });
});

describe("zitatMitQuelle", () => {
  it("setzt deutsche Anführungszeichen und die Quelle dahinter", () => {
    expect(zitatMitQuelle("ein Esel", STELLE, "de")).toBe("„ein Esel“ — 1. Mose 49:14 (NWÜ)");
  });

  it("schreibt einen Bereich in der Schreibweise der Publikationen aus", () => {
    const bereich: ScriptureRef = { book: MOSE, chapter: 49, startVerse: 14, endVerse: 15 };
    expect(zitatMitQuelle("x", bereich, "de")).toContain("1. Mose 49:14, 15");
  });

  it("folgt der Sprache", () => {
    expect(zitatMitQuelle("a donkey", STELLE, "en")).toContain("(NWT)");
  });
});
