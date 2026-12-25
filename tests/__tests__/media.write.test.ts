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

const INDEX_PATH = "_System/Medien/medien-index.md";
const MOSE = BIBLE_BOOKS[0];

function fakeVault(start: string) {
  let content = start;
  const index = new TFile();
  index.path = INDEX_PATH;
  const folder = new TFolder();

  return {
    content: () => content,
    app: {
      vault: {
        getAbstractFileByPath: (p: string) => {
          if (p === INDEX_PATH) return index;
          if (p === "_System/Bibel") return folder;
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
  expect(yaml, "no frontmatter left").not.toBeNull();
  return yamlLoad(yaml as string) as Record<string, never>;
}

const settings = () => mergeSettings(undefined);

beforeEach(() => {
  (globalThis as never as { __notices?: unknown[] }).__notices = [];
});

const notices = () => ((globalThis as never as { __notices?: unknown[] }).__notices ?? []) as string[];

describe("MediaIndexManager.linkMedium — hand-written index file", () => {
  it("does not enter a file twice when title comes before file", async () => {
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

    expect(success, "nothing to do").toBe(false);
    expect(notices().join(" ")).toContain("bereits verknüpft");
    expect(media.forVerse(MOSE, 49, 14)).toHaveLength(1);
  });

  it("appends to a long-form key instead of creating a second one", async () => {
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
    expect(Object.keys(block), "no second key for the same verse").toEqual([
      "1. Mose 49:14",
    ]);
    expect(block["1. Mose 49:14"]).toHaveLength(2);
    expect(media.forVerse(MOSE, 49, 14)).toHaveLength(2);
  });

  it("recognises an already-linked file under the German comma form too", async () => {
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

    expect(v.content(), "unchanged").not.toContain("1Mo 49:14");
    expect(media.forVerse(MOSE, 49, 14)).toHaveLength(1);
  });

  it("creates a new key when the verse does not occur yet", async () => {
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

describe("MediaIndexManager.linkMedium — the safety net", () => {
  it("does not write when that would produce invalid YAML", async () => {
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
    expect(v.content(), "the file stays as it was").toBe(raw);
    expect(notices().join(" "), "the reason belongs in the notice").toContain("gültiges YAML");
    expect(notices().join(" "), "and what the user can do instead").toContain(
      '- file: "Resources/Files/karte.png"',
    );
  });

  it("leaves other frontmatter fields and the text below standing", async () => {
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

    const parsedYaml = asYaml(v.content()) as unknown as Record<string, unknown>;
    expect(parsedYaml.tags).toEqual(["bibel"]);
    expect(parsedYaml.autor).toBe("Yves");
    expect(v.content()).toContain("# Karten zu 1. Mose");
    expect(v.content()).toContain("Eigener Text.");
  });

  it("does not take on a non-empty flow mapping at all", async () => {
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
  it("gives the same, now accurate reason for an anchor", async () => {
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

  it("does not write when another frontmatter field would vanish", async () => {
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

  it("does not write when an existing media entry would vanish", async () => {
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
describe("MediaIndexManager.linkMedium — unfinished frontmatter", () => {
  const kaputt = `---
media_attachments:
  "1Mo 49:14":
    - file: "Resources/Files/alt.png"
`;

  it("does not write and leaves the file character for character", async () => {
    const v = fakeVault(kaputt);
    const m = new MediaIndexManager(v.app, () => mergeSettings(undefined));
    await m.reload();

    const ok = await m.linkMedium(MOSE, 49, 14, medium("Resources/Files/neu.png"));

    expect(ok).toBe(false);
    expect(v.content()).toBe(kaputt);
  });

  it("says which line is missing", async () => {
    (globalThis as any).__notices = [];
    const v = fakeVault(kaputt);
    const m = new MediaIndexManager(v.app, () => mergeSettings(undefined));
    await m.reload();
    await m.linkMedium(MOSE, 49, 14, medium("Resources/Files/neu.png"));

    const notices = ((globalThis as any).__notices as string[]).join("\n");
    expect(notices).toContain("schliesst die Frontmatter aber nicht");
  });

  it("a file with no frontmatter at all still gets one", async () => {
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
 * With the default `_System/Bibel/medien-index.md` it never showed: no
 * umlaut in it. Move the index — and the setting invites that — and
 * `indexFileRef()` did not find the existing file, so `linkMedium` ran into an
 * uncaught `vault.create` on a path that already exists.
 */
describe("MediaIndexManager — decomposed spelling in the index path", () => {
  const NFC = "_System/Bibel/medien-übersicht.md";
  const NFD = NFC.normalize("NFD");

  /** A vault that knows the path only decomposed — as macOS stores it. */
  function vaultWithNfdFile(content: string) {
    let saved = content;
    const created: string[] = [];
    const file: any = Object.assign(new TFile(), { path: NFD, basename: "medien-übersicht" });
    const app: any = {
      vault: {
        getAbstractFileByPath: (p: string) => {
          if (p === NFD) return file;
          if (p === "_System/Bibel") return Object.assign(new TFolder(), { path: p });
          return null;
        },
        createFolder: async () => {},
        create: async (p: string) => {
          created.push(p);
          throw new Error("File already exists.");
        },
        cachedRead: async () => saved,
        process: async (_f: unknown, fn: (d: string) => string) => (saved = fn(saved)),
      },
      metadataCache: { getFirstLinkpathDest: () => null },
    };
    return { app, created, content: () => saved };
  }

  const settings = () => ({ ...mergeSettings(undefined), mediaIndexPath: NFC });

  it("finds the decomposed file and writes into it", async () => {
    const v = vaultWithNfdFile('---\nmedia_attachments:\n  "1Mo 49:14":\n    - file: "a.png"\n---\n');
    const m = new MediaIndexManager(v.app, settings);

    const file: any = Object.assign(new TFile(), { path: "b.png", basename: "b" });
    const success = await m.linkMedium(BIBLE_BOOKS[0], 49, 15, file);

    expect(v.created, "no second index file created").toEqual([]);
    expect(success).toBe(true);
    expect(v.content()).toContain("b.png");
    expect(v.content(), "the existing entry stays").toContain("a.png");
  });

  it("reads it in through reload() too", async () => {
    const v = vaultWithNfdFile('---\nmedia_attachments:\n  "1Mo 49:14":\n    - file: "a.png"\n---\n');
    const m = new MediaIndexManager(v.app, settings);
    await m.reload();

    expect(m.forVerse(BIBLE_BOOKS[0], 49, 14)).toHaveLength(1);
  });

  it("reports it instead of letting an exception propagate", async () => {
    // A vault where the file appears under no spelling but `create` fails all
    // the same — because a folder sits there, say.
    const app: any = {
      vault: {
        getAbstractFileByPath: (p: string) =>
          p === "_System/Bibel" ? Object.assign(new TFolder(), { path: p }) : null,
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

describe("MediaIndexManager.remove — the same safety net as linking", () => {
  const two = [
    "---",
    "other_field: bleibt",
    "media_attachments:",
    '  "1Mo 49:14":',
    '    - file: "a.png"',
    '    - file: "b.png"',
    "---",
    "",
    "Freier Text darunter.",
    "",
  ].join("\n");

  it("removes the entry, keeps everything else and reports it", async () => {
    const v = fakeVault(two);
    const media = new MediaIndexManager(v.app, settings);

    const outcome = await media.remove(MOSE, 49, 14, "a.png");

    expect(outcome).toBe("removed");
    const after = asYaml(v.content());
    expect(after["media_attachments"]).toEqual({ "1Mo 49:14": [{ file: "b.png" }] });
    expect(after["other_field"]).toBe("bleibt");
    expect(v.content()).toContain("Freier Text darunter.");
    expect(media.forVerse(MOSE, 49, 14).map((hit) => hit.file)).toEqual(["b.png"]);
  });

  it("removes an entry written by hand as a bare file name when asked for the full path", async () => {
    const raw = ["---", "media_attachments:", '  "1. Mose 49:14":', "    - file: karte.png", '  "1Mo 49:14":', '    - file: "b.png"', "---", ""].join("\n");
    const v = fakeVault(raw);
    const media = new MediaIndexManager(v.app, settings);

    const outcome = await media.remove(MOSE, 49, 14, "_System/Medien/karte.png");

    expect(outcome).toBe("removed");
    expect(asYaml(v.content())["media_attachments"]).toEqual({ "1Mo 49:14": [{ file: "b.png" }] });
    expect(notices()).toEqual([]);
  });

  it("says „absent“ and writes nothing when the entry is already gone", async () => {
    const v = fakeVault(two);
    const media = new MediaIndexManager(v.app, settings);

    const outcome = await media.remove(MOSE, 49, 14, "nicht-da.png");

    expect(outcome).toBe("absent");
    expect(v.content()).toBe(two);
    expect(notices(), "not an error").toEqual([]);
  });

  it("says „unsafe“, writes nothing and names the entry for a form it cannot handle", async () => {
    const raw = [
      "---",
      "media_attachments:",
      '  "1Mo 49:14":',
      '    - {file: "a.png", title: "Karte"}',
      "---",
      "",
    ].join("\n");
    const v = fakeVault(raw);
    const media = new MediaIndexManager(v.app, settings);

    const outcome = await media.remove(MOSE, 49, 14, "a.png");

    expect(outcome).toBe("unsafe");
    expect(v.content(), "the file stays as it was").toBe(raw);
    const said = notices().join(" ");
    expect(said).toContain("a.png");
    expect(said, "and what to do by hand").toContain("von Hand");
  });

  it("refuses a result in which a neighbour would vanish too", () => {
    const v = fakeVault(two);
    const media = new MediaIndexManager(v.app, settings) as any;
    const damaged = ["---", "other_field: bleibt", "media_attachments: {}", "---", ""].join("\n");

    const objection = media.staysReadable(two, damaged, { kind: "removed", key: "1Mo 49:14", file: "a.png" });

    expect(objection).toContain("b.png");
  });

  it("refuses a result in which the removed entry is still there", () => {
    const v = fakeVault(two);
    const media = new MediaIndexManager(v.app, settings) as any;

    const objection = media.staysReadable(two, two, { kind: "removed", key: "1Mo 49:14", file: "a.png" });

    expect(objection).toContain("a.png");
  });
});

describe("a linked file renamed in the vault", () => {
  const INDEX = '---\nmedia_attachments:\n  "1Mo 49:14":\n    - file: "A/bild.png"\n      title: "Karte"\n  "1Mo 49:15":\n    - file: "A/bild.png"\n---\nText bleibt.\n';

  async function manager(start: string) {
    const v = fakeVault(start);
    const settings = mergeSettings({ mediaIndexPath: INDEX_PATH });
    const m = new MediaIndexManager(v.app, () => settings);
    await m.reload();
    return { v, m };
  }

  it("takes its entries along, and nothing else changes", async () => {
    const { v, m } = await manager(INDEX);
    await m.followRename("A/bild.png", "B/karte.png");
    expect(v.content()).toBe(
      '---\nmedia_attachments:\n  "1Mo 49:14":\n    - file: "B/karte.png"\n      title: "Karte"\n  "1Mo 49:15":\n    - file: "B/karte.png"\n---\nText bleibt.\n',
    );
    expect(m.forVerse(MOSE, 49, 14)[0].file).toBe("B/karte.png");
  });

  it("writes nothing for a file the index does not name", async () => {
    const { v, m } = await manager(INDEX);
    const process = (v.app as any).vault.process;
    let writes = 0;
    (v.app as any).vault.process = (...args: unknown[]) => (writes++, process(...args));
    await m.followRename("A/anderes.png", "B/anderes.png");
    expect(writes).toBe(0);
  });

  it("knows every verse a file hangs on", async () => {
    const { m } = await manager(INDEX);
    expect(m.versesOf("A/bild.png")).toEqual(["1. Mose 49:14", "1. Mose 49:15"]);
  });
});
