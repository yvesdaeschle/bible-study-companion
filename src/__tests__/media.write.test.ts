import { describe, it, expect, beforeEach } from "vitest";
import { load as yamlLoad } from "js-yaml";
import { TFile, TFolder } from "obsidian";
import { MediaIndexManager } from "../indexers/MediaIndexManager";
import { mergeSettings } from "../core/settings";
import { frontmatterOf } from "../core/mediaIndex";
import { BIBLE_BOOKS } from "../data/bibleBooks";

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
    expect(meldungen().join(" ")).toContain("einzeilige Abbildung");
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
