import { describe, it, expect, beforeEach } from "vitest";
import { load as yamlLoad } from "js-yaml";
import { TFile, TFolder } from "obsidian";
import { MediaIndexManager } from "../../src/indexers/MediaIndexManager";
import { mergeSettings } from "../../src/core/settings";
import { frontmatterOf } from "../../src/core/mediaIndex";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";

/**
 * Writing into the media index, through the whole adapter.
 *
 * The core knows no book names — whether two written keys mean the same verse
 * is something only the adapter knows. Two silent bugs sat exactly on that
 * seam, and both showed up only here: one made a hand-made entry invisible,
 * the other created a second key block for the same verse. In both cases the
 * file then appeared twice in the study pane.
 */

const INDEXPFAD = "Resources/Bibel/Medien/medien-index.md";
const MOSE = BIBLE_BOOKS[0];

function fakeVault(start: string) {
  let content = start;
  const index = new TFile();
  index.path = INDEXPFAD;
  const folder = new TFolder();

  return {
    content: () => content,
    app: {
      vault: {
        getAbstractFileByPath: (p: string) => {
          if (p === INDEXPFAD) return index;
          if (p === "Resources/Bibel/Medien") return folder;
          return null;
        },
        cachedRead: async () => content,
        process: async (_f: unknown, fn: (d: string) => string) => {
          content = fn(content);
          return content;
        },
        create: async () => index,
        createFolder: async () => folder,
      },
      metadataCache: { getFirstLinkpathDest: () => null },
    } as never,
  };
}

function medium(path: string): TFile {
  const f = new TFile();
  f.path = path;
  f.basename = path.split("/").pop()!.replace(/\.[^.]+$/, "");
  return f;
}

function asYaml(markdown: string): Record<string, never> {
  const yaml = frontmatterOf(markdown);
  expect(yaml, "keine Frontmatter mehr").not.toBeNull();
  return yamlLoad(yaml as string) as Record<string, never>;
}

const settings = () => mergeSettings(undefined);

beforeEach(() => {
  (globalThis as never as { __notices?: unknown[] }).__notices = [];
});

const notices = () => ((globalThis as never as { __notices?: unknown[] }).__notices ?? []) as string[];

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
    const media = new MediaIndexManager(v.app, settings);
    await media.reload();

    const success = await media.linkMedium(MOSE, 49, 14, medium("Resources/Files/karte.png"));

    expect(success, "nichts zu tun").toBe(false);
    expect(notices().join(" ")).toContain("bereits verknüpft");
    expect(media.forVerse(MOSE, 49, 14)).toHaveLength(1);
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
    const media = new MediaIndexManager(v.app, settings);
    await media.reload();

    const success = await media.linkMedium(MOSE, 49, 14, medium("Resources/Files/zweite.png"));

    expect(success).toBe(true);
    const block = asYaml(v.content()).media_attachments as unknown as Record<string, unknown[]>;
    expect(Object.keys(block), "kein zweiter Schlüssel für denselben Vers").toEqual([
      "1. Mose 49:14",
    ]);
    expect(block["1. Mose 49:14"]).toHaveLength(2);
    expect(media.forVerse(MOSE, 49, 14)).toHaveLength(2);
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
    const media = new MediaIndexManager(v.app, settings);
    await media.reload();

    await media.linkMedium(MOSE, 49, 14, medium("Resources/Files/karte.png"));

    expect(v.content(), "unverändert").not.toContain("1Mo 49:14");
    expect(media.forVerse(MOSE, 49, 14)).toHaveLength(1);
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
    const media = new MediaIndexManager(v.app, settings);
    await media.reload();

    expect(await media.linkMedium(MOSE, 49, 14, medium("Resources/Files/karte.png"))).toBe(true);

    const block = asYaml(v.content()).media_attachments as unknown as Record<string, unknown[]>;
    expect(Object.keys(block).sort()).toEqual(["1Mo 49:14", "Mt 24:14"]);
  });
});

describe("MediaIndexManager.verknuepfe — das Netz", () => {
  it("schreibt nicht, wenn dabei ungültiges YAML entstünde", async () => {
    // Tabs as indentation: the line-by-line inserter adopts them, and YAML
    // forbids them. Better a missing entry than a frontmatter nobody can read
    // any more.
    const raw = ["---", "media_attachments:", '\t"1Mo 49:14":', '\t\t- file: "a.png"', "---", ""].join(
      "\n",
    );
    const v = fakeVault(raw);
    const media = new MediaIndexManager(v.app, settings);

    const success = await media.linkMedium(MOSE, 49, 14, medium("Resources/Files/karte.png"));

    expect(success).toBe(false);
    expect(v.content(), "die Datei bleibt, wie sie war").toBe(raw);
    expect(notices().join(" "), "der Grund gehört in die Meldung").toContain("gültiges YAML");
    expect(notices().join(" "), "und was der Nutzer stattdessen tun kann").toContain(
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
    const media = new MediaIndexManager(v.app, settings);
    await media.reload();

    expect(await media.linkMedium(MOSE, 49, 14, medium("Resources/Files/karte.png"))).toBe(true);

    const readBack = asYaml(v.content()) as unknown as Record<string, unknown>;
    expect(readBack.tags).toEqual(["bibel"]);
    expect(readBack.autor).toBe("Yves");
    expect(v.content()).toContain("# Karten zu 1. Mose");
    expect(v.content()).toContain("Eigener Text.");
  });

  it("nimmt eine nicht-leere Fluss-Abbildung gar nicht erst an", async () => {
    const raw = ['---', 'media_attachments: { "Mt 24:14": [] }', "---", ""].join("\n");
    const v = fakeVault(raw);
    const media = new MediaIndexManager(v.app, settings);

    expect(await media.linkMedium(MOSE, 49, 14, medium("Resources/Files/karte.png"))).toBe(false);
    expect(v.content()).toBe(raw);
    expect(notices().join(" ")).toContain("in derselben Zeile");
  });

  /*
   * A YAML anchor is not a flow mapping — the notice said so anyway. Anyone
   * going on to look for `{…}` finds nothing and is stuck.
   */
  it("nennt bei einem Anker denselben, jetzt zutreffenden Grund", async () => {
    const raw = [
      "---",
      "gemeinsam: &g",
      '  - file: "a.png"',
      "media_attachments: *g",
      "---",
      "",
    ].join("\n");
    const v = fakeVault(raw);
    const media = new MediaIndexManager(v.app, settings);

    expect(await media.linkMedium(MOSE, 49, 14, medium("Resources/Files/karte.png"))).toBe(false);
    expect(v.content()).toBe(raw);
    expect(notices().join(" ")).toContain("in derselben Zeile");
    expect(notices().join(" ")).not.toContain("{…}");
  });

  it("schreibt nicht, wenn dabei ein fremdes Frontmatter-Feld verschwände", async () => {
    // No route there through today's inserter — the check is the net for
    // tomorrow. It used to be blind to this: it only checked whether the new
    // entry was there, not whether the old ones still were.
    const v = fakeVault('---\ntags: [x]\nmedia_attachments:\n---\n');
    const media = new MediaIndexManager(v.app, settings);
    const kaputt = media as unknown as {
      staysReadable(a: string, b: string, c: string, d: string): string | null;
    };

    expect(
      kaputt.staysReadable(
        '---\ntags: [x]\nmedia_attachments:\n---\n',
        '---\nmedia_attachments:\n  "1Mo 49:14":\n    - file: "a.png"\n---\n',
        "1Mo 49:14",
        "a.png",
      ),
    ).toContain('"tags"');
  });

  it("schreibt nicht, wenn dabei ein vorhandener Medieneintrag verschwände", async () => {
    const v = fakeVault("---\nmedia_attachments:\n---\n");
    const media = new MediaIndexManager(v.app, settings);
    const kaputt = media as unknown as {
      staysReadable(a: string, b: string, c: string, d: string): string | null;
    };

    expect(
      kaputt.staysReadable(
        '---\nmedia_attachments:\n  "Mt 24:14":\n    - file: "alt.png"\n---\n',
        '---\nmedia_attachments:\n  "1Mo 49:14":\n    - file: "neu.png"\n---\n',
        "1Mo 49:14",
        "neu.png",
      ),
    ).toContain("alt.png");
  });
});

/*
 * An unfinished frontmatter is not "no frontmatter yet".
 *
 * `parts` does not tell the two apart — to it, a file that starts with `---`
 * and never closes simply has no frontmatter. The inserter then put a whole
 * new one in front, and the unfinished one slid into the body along with its
 * entries. Nothing was lost, but the index no longer saw the entries and would
 * have entered the same file a second time. `staysReadable` could not catch
 * it: it had read nothing beforehand and therefore found nothing to preserve.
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

    const ok = await m.linkMedium(MOSE, 49, 14, medium("Resources/Files/neu.png"));

    expect(ok).toBe(false);
    expect(v.content()).toBe(kaputt);
  });

  it("sagt, welche Zeile fehlt", async () => {
    (globalThis as any).__notices = [];
    const v = fakeVault(kaputt);
    const m = new MediaIndexManager(v.app, () => mergeSettings(undefined));
    await m.reload();
    await m.linkMedium(MOSE, 49, 14, medium("Resources/Files/neu.png"));

    const notices = ((globalThis as any).__notices as string[]).join("\n");
    expect(notices).toContain("schliesst die Frontmatter aber nicht");
  });

  it("eine Datei ganz ohne Frontmatter bekommt weiterhin eine", async () => {
    const v = fakeVault("Nur Text, kein YAML.\n");
    const m = new MediaIndexManager(v.app, () => mergeSettings(undefined));
    await m.reload();

    expect(await m.linkMedium(MOSE, 49, 14, medium("Resources/Files/neu.png"))).toBe(true);
    expect(asYaml(v.content())).toHaveProperty("media_attachments");
    expect(v.content()).toContain("Nur Text, kein YAML.");
  });
});

/*
 * Finding the index file through both Unicode spellings.
 *
 * `getAbstractFileByPath` compares strings, and on macOS an umlaut sits
 * decomposed on disk. That is exactly what `vaultAccess.findFile` is for, and
 * `noteManager` even uses `pathVariants` for its collision check —
 * `MediaIndexManager` was the one adapter with a direct lookup.
 *
 * With the default `Resources/Bibel/Medien/media-index.md` it never showed: no
 * umlaut in it. Move the index — and the setting invites that — and
 * `indexFile2()` did not find the existing file, so `linkMedium` ran into an
 * uncaught `vault.create` on a path that already exists.
 */
describe("MediaIndexManager — zerlegte Schreibweise im Indexpfad", () => {
  const NFC = "Resources/Bibel/Medien/medien-übersicht.md";
  const NFD = NFC.normalize("NFD");

  /** A vault that knows the path only decomposed — as macOS stores it. */
  function vaultWithNfdFile(content: string) {
    let gespeichert = content;
    const created: string[] = [];
    const file: any = Object.assign(new TFile(), { path: NFD, basename: "medien-übersicht" });
    const app: any = {
      vault: {
        getAbstractFileByPath: (p: string) => {
          if (p === NFD) return file;
          if (p === "Resources/Bibel/Medien") return Object.assign(new TFolder(), { path: p });
          return null;
        },
        createFolder: async () => {},
        create: async (p: string) => {
          created.push(p);
          throw new Error("File already exists.");
        },
        cachedRead: async () => gespeichert,
        process: async (_f: unknown, fn: (d: string) => string) => (gespeichert = fn(gespeichert)),
      },
      metadataCache: { getFirstLinkpathDest: () => null },
    };
    return { app, created, content: () => gespeichert };
  }

  const settings = () => ({ ...mergeSettings(undefined), mediaIndexPath: NFC });

  it("findet die zerlegt abgelegte Datei und schreibt in sie hinein", async () => {
    const v = vaultWithNfdFile('---\nmedia_attachments:\n  "1Mo 49:14":\n    - file: "a.png"\n---\n');
    const m = new MediaIndexManager(v.app, settings);

    const file: any = Object.assign(new TFile(), { path: "b.png", basename: "b" });
    const success = await m.linkMedium(BIBLE_BOOKS[0], 49, 15, file);

    expect(v.created, "keine zweite Indexdatei angelegt").toEqual([]);
    expect(success).toBe(true);
    expect(v.content()).toContain("b.png");
    expect(v.content(), "der vorhandene Eintrag bleibt").toContain("a.png");
  });

  it("liest sie auch über reload() ein", async () => {
    const v = vaultWithNfdFile('---\nmedia_attachments:\n  "1Mo 49:14":\n    - file: "a.png"\n---\n');
    const m = new MediaIndexManager(v.app, settings);
    await m.reload();

    expect(m.forVerse(BIBLE_BOOKS[0], 49, 14)).toHaveLength(1);
  });

  it("meldet es, statt eine Ausnahme durchschlagen zu lassen", async () => {
    // A vault where the file appears under no spelling but `create` fails all
    // the same — because a folder sits there, say.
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
    const m = new MediaIndexManager(app, settings);
    (globalThis as any).__notices = [];

    const file: any = Object.assign(new TFile(), { path: "b.png", basename: "b" });
    await expect(m.linkMedium(BIBLE_BOOKS[0], 49, 15, file)).resolves.toBe(false);
    expect(((globalThis as any).__notices ?? []).join(" ")).toContain("konnte nicht angelegt werden");
  });
});
