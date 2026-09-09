import { describe, it, expect, beforeEach } from "vitest";
import { load as yamlLoad } from "js-yaml";
import { TFile, TFolder } from "obsidian";
import { MediaIndexManager } from "../../src/indexers/MediaIndexManager";
import { mergeSettings } from "../../src/core/settings";
import { frontmatterOf } from "../../src/core/mediaIndex";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";

/**
 * Schreiben in den Medien-Index, durch den ganzen Adapter.
 *
 * Der Kern kennt keine Buchnamen — ob zwei geschriebene Schlüssel denselben
 * Vers meinen, weiss nur der Adapter. Genau an dieser Naht sassen zwei stille
 * Fehler, und beide zeigten sich erst hier: der eine liess einen von Hand
 * gesetzten Eintrag unsichtbar werden, der andere legte einen zweiten
 * Schlüsselblock für denselben Vers an. In beiden Fällen stand die Datei
 * danach doppelt im Studienbereich.
 */

const INDEXPFAD = "Resources/Bibel/Medien/medien-index.md";
const MOSE = BIBLE_BOOKS[0];

function fakeVault(start: string) {
  let inhalt = start;
  const index = new TFile();
  index.path = INDEXPFAD;
  const ordner = new TFolder();

  return {
    inhalt: () => inhalt,
    app: {
      vault: {
        getAbstractFileByPath: (p: string) => {
          if (p === INDEXPFAD) return index;
          if (p === "Resources/Bibel/Medien") return ordner;
          return null;
        },
        cachedRead: async () => inhalt,
        process: async (_f: unknown, fn: (d: string) => string) => {
          inhalt = fn(inhalt);
          return inhalt;
        },
        create: async () => index,
        createFolder: async () => ordner,
      },
      metadataCache: { getFirstLinkpathDest: () => null },
    } as never,
  };
}

function medium(pfad: string): TFile {
  const f = new TFile();
  f.path = pfad;
  f.basename = pfad.split("/").pop()!.replace(/\.[^.]+$/, "");
  return f;
}

function alsYaml(markdown: string): Record<string, never> {
  const yaml = frontmatterOf(markdown);
  expect(yaml, "keine Frontmatter mehr").not.toBeNull();
  return yamlLoad(yaml as string) as Record<string, never>;
}

const einstellungen = () => mergeSettings(undefined);

beforeEach(() => {
  (globalThis as never as { __notices?: unknown[] }).__notices = [];
});

const meldungen = () => ((globalThis as never as { __notices?: unknown[] }).__notices ?? []) as string[];

describe("MediaIndexManager.verknuepfe — von Hand geschriebene Indexdatei", () => {
  it("trägt eine Datei nicht zweimal ein, wenn title vor file steht", async () => {
    const v = fakeVault(
      [
        "---",
        "media_attachments:",
        '  "1Mo 49:14":',
        '    - title: "Karte"',
        '      file: "Resources/Files/karte.png"',
        "---",
        "",
      ].join("\n"),
    );
    const medien = new MediaIndexManager(v.app, einstellungen);
    await medien.reload();

    const erfolg = await medien.verknuepfe(MOSE, 49, 14, medium("Resources/Files/karte.png"));

    expect(erfolg, "nichts zu tun").toBe(false);
    expect(meldungen().join(" ")).toContain("bereits verknüpft");
    expect(medien.forVerse(MOSE, 49, 14)).toHaveLength(1);
  });

  it("hängt an einen Schlüssel in Langform an, statt einen zweiten anzulegen", async () => {
    const v = fakeVault(
      [
        "---",
        "media_attachments:",
        '  "1. Mose 49:14":',
        '    - file: "Resources/Files/karte.png"',
        "---",
        "",
      ].join("\n"),
    );
    const medien = new MediaIndexManager(v.app, einstellungen);
    await medien.reload();

    const erfolg = await medien.verknuepfe(MOSE, 49, 14, medium("Resources/Files/zweite.png"));

    expect(erfolg).toBe(true);
    const block = alsYaml(v.inhalt()).media_attachments as unknown as Record<string, unknown[]>;
    expect(Object.keys(block), "kein zweiter Schlüssel für denselben Vers").toEqual([
      "1. Mose 49:14",
    ]);
    expect(block["1. Mose 49:14"]).toHaveLength(2);
    expect(medien.forVerse(MOSE, 49, 14)).toHaveLength(2);
  });

  it("erkennt eine schon verknüpfte Datei auch unter der deutschen Kommaform", async () => {
    const v = fakeVault(
      [
        "---",
        "media_attachments:",
        '  "1. Mose 49,14":',
        '    - file: "Resources/Files/karte.png"',
        "---",
        "",
      ].join("\n"),
    );
    const medien = new MediaIndexManager(v.app, einstellungen);
    await medien.reload();

    await medien.verknuepfe(MOSE, 49, 14, medium("Resources/Files/karte.png"));

    expect(v.inhalt(), "unverändert").not.toContain("1Mo 49:14");
    expect(medien.forVerse(MOSE, 49, 14)).toHaveLength(1);
  });

  it("legt einen neuen Schlüssel an, wenn der Vers noch nicht vorkommt", async () => {
    const v = fakeVault(
      [
        "---",
        "media_attachments:",
        '  "Mt 24:14":',
        '    - file: "Resources/Files/predigt.png"',
        "---",
        "",
      ].join("\n"),
    );
    const medien = new MediaIndexManager(v.app, einstellungen);
    await medien.reload();

    expect(await medien.verknuepfe(MOSE, 49, 14, medium("Resources/Files/karte.png"))).toBe(true);

    const block = alsYaml(v.inhalt()).media_attachments as unknown as Record<string, unknown[]>;
    expect(Object.keys(block).sort()).toEqual(["1Mo 49:14", "Mt 24:14"]);
  });
});

describe("MediaIndexManager.verknuepfe — das Netz", () => {
  it("schreibt nicht, wenn dabei ungültiges YAML entstünde", async () => {
    // Tabulatoren als Einrückung: der zeilenweise Einfüger übernimmt sie, und
    // YAML verbietet sie. Lieber ein fehlender Eintrag als eine Frontmatter,
    // die keiner mehr lesen kann.
    const roh = ["---", "media_attachments:", '\t"1Mo 49:14":', '\t\t- file: "a.png"', "---", ""].join(
      "\n",
    );
    const v = fakeVault(roh);
    const medien = new MediaIndexManager(v.app, einstellungen);

    const erfolg = await medien.verknuepfe(MOSE, 49, 14, medium("Resources/Files/karte.png"));

    expect(erfolg).toBe(false);
    expect(v.inhalt(), "die Datei bleibt, wie sie war").toBe(roh);
    expect(meldungen().join(" "), "der Grund gehört in die Meldung").toContain("gültiges YAML");
    expect(meldungen().join(" "), "und was der Nutzer stattdessen tun kann").toContain(
      '- file: "Resources/Files/karte.png"',
    );
  });

  it("lässt fremde Frontmatter-Felder und den Text darunter stehen", async () => {
    const v = fakeVault(
      [
        "---",
        "tags: [bibel]",
        "autor: Yves",
        "media_attachments:",
        "  # Karten zu 1. Mose",
        '  "Mt 24:14":',
        '    - file: "a.png"',
        "---",
        "",
        "# Medien zur Bibel",
        "",
        "Eigener Text.",
      ].join("\n"),
    );
    const medien = new MediaIndexManager(v.app, einstellungen);
    await medien.reload();

    expect(await medien.verknuepfe(MOSE, 49, 14, medium("Resources/Files/karte.png"))).toBe(true);

    const gelesen = alsYaml(v.inhalt()) as unknown as Record<string, unknown>;
    expect(gelesen.tags).toEqual(["bibel"]);
    expect(gelesen.autor).toBe("Yves");
    expect(v.inhalt()).toContain("# Karten zu 1. Mose");
    expect(v.inhalt()).toContain("Eigener Text.");
  });

  it("nimmt eine nicht-leere Fluss-Abbildung gar nicht erst an", async () => {
    const roh = ['---', 'media_attachments: { "Mt 24:14": [] }', "---", ""].join("\n");
    const v = fakeVault(roh);
    const medien = new MediaIndexManager(v.app, einstellungen);

    expect(await medien.verknuepfe(MOSE, 49, 14, medium("Resources/Files/karte.png"))).toBe(false);
    expect(v.inhalt()).toBe(roh);
    expect(meldungen().join(" ")).toContain("in derselben Zeile");
  });

  /*
   * Ein YAML-Anker ist keine Fluss-Abbildung — die Meldung sagte es trotzdem.
   * Wer daraufhin nach `{…}` sucht, findet nichts und weiss nicht weiter.
   */
  it("nennt bei einem Anker denselben, jetzt zutreffenden Grund", async () => {
    const roh = [
      "---",
      "gemeinsam: &g",
      '  - file: "a.png"',
      "media_attachments: *g",
      "---",
      "",
    ].join("\n");
    const v = fakeVault(roh);
    const medien = new MediaIndexManager(v.app, einstellungen);

    expect(await medien.verknuepfe(MOSE, 49, 14, medium("Resources/Files/karte.png"))).toBe(false);
    expect(v.inhalt()).toBe(roh);
    expect(meldungen().join(" ")).toContain("in derselben Zeile");
    expect(meldungen().join(" ")).not.toContain("{…}");
  });

  it("schreibt nicht, wenn dabei ein fremdes Frontmatter-Feld verschwände", async () => {
    // Kein Weg dorthin über den Einfüger von heute — die Prüfung ist das Netz
    // für morgen. Sie war vorher blind dafür: geprüft wurde nur, ob der neue
    // Eintrag dasteht, nicht ob die alten noch da sind.
    const v = fakeVault('---\ntags: [x]\nmedia_attachments:\n---\n');
    const medien = new MediaIndexManager(v.app, einstellungen);
    const kaputt = medien as unknown as {
      bleibtLesbar(a: string, b: string, c: string, d: string): string | null;
    };

    expect(
      kaputt.bleibtLesbar(
        '---\ntags: [x]\nmedia_attachments:\n---\n',
        '---\nmedia_attachments:\n  "1Mo 49:14":\n    - file: "a.png"\n---\n',
        "1Mo 49:14",
        "a.png",
      ),
    ).toContain('"tags"');
  });

  it("schreibt nicht, wenn dabei ein vorhandener Medieneintrag verschwände", async () => {
    const v = fakeVault("---\nmedia_attachments:\n---\n");
    const medien = new MediaIndexManager(v.app, einstellungen);
    const kaputt = medien as unknown as {
      bleibtLesbar(a: string, b: string, c: string, d: string): string | null;
    };

    expect(
      kaputt.bleibtLesbar(
        '---\nmedia_attachments:\n  "Mt 24:14":\n    - file: "alt.png"\n---\n',
        '---\nmedia_attachments:\n  "1Mo 49:14":\n    - file: "neu.png"\n---\n',
        "1Mo 49:14",
        "neu.png",
      ),
    ).toContain("alt.png");
  });
});

/*
 * Eine angefangene Frontmatter ist kein „noch keine Frontmatter".
 *
 * `teile` unterscheidet die beiden nicht — für sie ist eine Datei, die mit
 * `---` beginnt und den Abschluss vermissen lässt, schlicht ohne Frontmatter.
 * Der Einfüger setzte daraufhin eine ganze neue davor, und die angefangene
 * rutschte samt ihrer Einträge in den Rumpf. Verloren war nichts, aber der
 * Index sah die Einträge nicht mehr und hätte dieselbe Datei ein zweites Mal
 * eingetragen. `bleibtLesbar` konnte das nicht auffangen: es hat vorher nichts
 * gelesen und deshalb nichts zu bewahren gefunden.
 */
describe("MediaIndexManager.verknuepfe — angefangene Frontmatter", () => {
  const kaputt = `---
media_attachments:
  "1Mo 49:14":
    - file: "Resources/Files/alt.png"
`;

  it("schreibt nicht und lässt die Datei zeichengenau stehen", async () => {
    const v = fakeVault(kaputt);
    const m = new MediaIndexManager(v.app, () => mergeSettings(undefined));
    await m.reload();

    const ok = await m.verknuepfe(MOSE, 49, 14, medium("Resources/Files/neu.png"));

    expect(ok).toBe(false);
    expect(v.inhalt()).toBe(kaputt);
  });

  it("sagt, welche Zeile fehlt", async () => {
    (globalThis as any).__notices = [];
    const v = fakeVault(kaputt);
    const m = new MediaIndexManager(v.app, () => mergeSettings(undefined));
    await m.reload();
    await m.verknuepfe(MOSE, 49, 14, medium("Resources/Files/neu.png"));

    const meldungen = ((globalThis as any).__notices as string[]).join("\n");
    expect(meldungen).toContain("schliesst die Frontmatter aber nicht");
  });

  it("eine Datei ganz ohne Frontmatter bekommt weiterhin eine", async () => {
    const v = fakeVault("Nur Text, kein YAML.\n");
    const m = new MediaIndexManager(v.app, () => mergeSettings(undefined));
    await m.reload();

    expect(await m.verknuepfe(MOSE, 49, 14, medium("Resources/Files/neu.png"))).toBe(true);
    expect(alsYaml(v.inhalt())).toHaveProperty("media_attachments");
    expect(v.inhalt()).toContain("Nur Text, kein YAML.");
  });
});

/*
 * Die Indexdatei über beide Unicode-Schreibweisen finden.
 *
 * `getAbstractFileByPath` vergleicht Zeichenketten, und unter macOS steht ein
 * Umlaut auf der Platte zerlegt. Genau dafür gibt es `vaultAccess.findFile`,
 * und `noteManager` benutzt `pathVariants` sogar für die Kollisionsprüfung —
 * `MediaIndexManager` war der einzige Adapter mit einer direkten Abfrage.
 *
 * Mit der Vorgabe `Resources/Bibel/Medien/medien-index.md` fiel das nicht auf:
 * kein Umlaut darin. Verlegt der Nutzer den Index — die Einstellung lädt dazu
 * ein —, fand `indexDatei()` die vorhandene Datei nicht und `verknuepfe` lief
 * in ein ungefangenes `vault.create` auf einen Pfad, den es schon gibt.
 */
describe("MediaIndexManager — zerlegte Schreibweise im Indexpfad", () => {
  const NFC = "Resources/Bibel/Medien/medien-übersicht.md";
  const NFD = NFC.normalize("NFD");

  /** Ein Vault, der den Pfad nur zerlegt kennt — so legt macOS ihn ab. */
  function vaultMitNfdDatei(inhalt: string) {
    let gespeichert = inhalt;
    const angelegt: string[] = [];
    const datei: any = Object.assign(new TFile(), { path: NFD, basename: "medien-übersicht" });
    const app: any = {
      vault: {
        getAbstractFileByPath: (p: string) => {
          if (p === NFD) return datei;
          if (p === "Resources/Bibel/Medien") return Object.assign(new TFolder(), { path: p });
          return null;
        },
        createFolder: async () => {},
        create: async (p: string) => {
          angelegt.push(p);
          throw new Error("File already exists.");
        },
        cachedRead: async () => gespeichert,
        process: async (_f: unknown, fn: (d: string) => string) => (gespeichert = fn(gespeichert)),
      },
      metadataCache: { getFirstLinkpathDest: () => null },
    };
    return { app, angelegt, inhalt: () => gespeichert };
  }

  const einstellungen = () => ({ ...mergeSettings(undefined), mediaIndexPath: NFC });

  it("findet die zerlegt abgelegte Datei und schreibt in sie hinein", async () => {
    const v = vaultMitNfdDatei('---\nmedia_attachments:\n  "1Mo 49:14":\n    - file: "a.png"\n---\n');
    const m = new MediaIndexManager(v.app, einstellungen);

    const datei: any = Object.assign(new TFile(), { path: "b.png", basename: "b" });
    const erfolg = await m.verknuepfe(BIBLE_BOOKS[0], 49, 15, datei);

    expect(v.angelegt, "keine zweite Indexdatei angelegt").toEqual([]);
    expect(erfolg).toBe(true);
    expect(v.inhalt()).toContain("b.png");
    expect(v.inhalt(), "der vorhandene Eintrag bleibt").toContain("a.png");
  });

  it("liest sie auch über reload() ein", async () => {
    const v = vaultMitNfdDatei('---\nmedia_attachments:\n  "1Mo 49:14":\n    - file: "a.png"\n---\n');
    const m = new MediaIndexManager(v.app, einstellungen);
    await m.reload();

    expect(m.forVerse(BIBLE_BOOKS[0], 49, 14)).toHaveLength(1);
  });

  it("meldet es, statt eine Ausnahme durchschlagen zu lassen", async () => {
    // Ein Vault, in dem die Datei unter keiner Schreibweise auftaucht, aber
    // `create` trotzdem scheitert — etwa weil dort ein Ordner liegt.
    const app: any = {
      vault: {
        getAbstractFileByPath: (p: string) =>
          p === "Resources/Bibel/Medien" ? Object.assign(new TFolder(), { path: p }) : null,
        createFolder: async () => {},
        create: async () => {
          throw new Error("File already exists.");
        },
      },
      metadataCache: { getFirstLinkpathDest: () => null },
    };
    const m = new MediaIndexManager(app, einstellungen);
    (globalThis as any).__notices = [];

    const datei: any = Object.assign(new TFile(), { path: "b.png", basename: "b" });
    await expect(m.verknuepfe(BIBLE_BOOKS[0], 49, 15, datei)).resolves.toBe(false);
    expect(((globalThis as any).__notices ?? []).join(" ")).toContain("konnte nicht angelegt werden");
  });
});
