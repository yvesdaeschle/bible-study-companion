import { describe, it, expect } from "vitest";
import { load as yamlLoad } from "js-yaml";
import {
  readMediaAttachments,
  addMediaEntry,
  removeMediaEntry,
  hasMediaEntry,
  mediaKind,
  fallbackTitle,
  emptyMediaIndex,
  quote,
  frontmatterOf,
  type MediaEntry,
} from "../../src/core/mediaIndex";

const INDEX = `---
media_attachments:
  "1Mo 49:14":
    - file: "Resources/Files/Gebiet Issachar.png"
      title: "Karte des Zuteilungsgebiets"
  "Mt 24:14":
    - file: "Resources/Files/predigtwerk.mp3"
      title: "Weltweiter Predigtbericht"
    - file: "Resources/Files/karte.pdf"
---

# Medien zur Bibel

Freier Text darunter.
`;

/**
 * Reading the way the adapter does: a real YAML parser first, then walking the
 * structure. `readMediaAttachments` never sees Markdown.
 */
function readFile(markdown: string): Map<string, MediaEntry[]> {
  const yaml = frontmatterOf(markdown);
  return readMediaAttachments(yaml === null ? null : yamlLoad(yaml));
}

/**
 * Inserting the way the adapter does: read first, then insert.
 *
 * The writer does not work out for itself what is already there — that is the
 * heart of it. A writer that confirms its own reading only confirms that both
 * share the same misconception.
 */
function insert(markdown: string, key: string, file: string, title?: string): string {
  return addMediaEntry(markdown, readFile(markdown), key, file, title);
}

describe("mediaKind", () => {
  it("recognises images", () => {
    for (const e of ["png", "jpg", "jpeg", "gif", "webp", "svg", "avif"]) {
      expect(mediaKind(`x.${e}`), e).toBe("image");
    }
  });

  it("recognises audio, video and PDF", () => {
    expect(mediaKind("x.mp3")).toBe("audio");
    expect(mediaKind("x.m4a")).toBe("audio");
    expect(mediaKind("x.mp4")).toBe("video");
    expect(mediaKind("x.pdf")).toBe("pdf");
  });

  it("ignores letter case", () => {
    expect(mediaKind("Bild.PNG")).toBe("image");
  });

  it("returns 'other' for anything unknown", () => {
    expect(mediaKind("x.zip")).toBe("other");
    expect(mediaKind("ohne-endung")).toBe("other");
  });

  it("is not fooled by dots in the path", () => {
    expect(mediaKind("Resources/1. Mose/bild.png")).toBe("image");
  });
});

describe("fallbackTitle", () => {
  it("takes the filename without its extension", () => {
    expect(fallbackTitle("Resources/Files/Gebiet Issachar.png")).toBe("Gebiet Issachar");
  });

  it("copes with a path that has no folder", () => {
    expect(fallbackTitle("bild.jpg")).toBe("bild");
  });
});

describe("parseMediaIndex", () => {
  const index = readFile(INDEX);

  it("reads every verse key", () => {
    expect([...index.keys()]).toEqual(["1Mo 49:14", "Mt 24:14"]);
  });

  it("reads file and title", () => {
    expect(index.get("1Mo 49:14")).toEqual([
      { file: "Resources/Files/Gebiet Issachar.png", title: "Karte des Zuteilungsgebiets" },
    ]);
  });

  it("reads several entries under one key", () => {
    expect(index.get("Mt 24:14")).toHaveLength(2);
  });

  it("copes with an entry that has no title", () => {
    expect(index.get("Mt 24:14")?.[1]).toEqual({ file: "Resources/Files/karte.pdf" });
  });

  it("returns nothing when the frontmatter is missing", () => {
    expect(readFile("Nur Text.").size).toBe(0);
    expect(readFile("").size).toBe(0);
  });

  it("returns nothing for frontmatter without media_attachments", () => {
    expect(readFile("---\ntags: [x]\n---\n").size).toBe(0);
  });

  it("copes with single quotes and with none", () => {
    const raw = `---
media_attachments:
  '1Mo 1:1':
    - file: 'a.png'
  1Mo 1:2:
    - file: b.png
---
`;
    const parsedYaml = readFile(raw);
    expect(parsedYaml.get("1Mo 1:1")).toEqual([{ file: "a.png" }]);
    expect(parsedYaml.get("1Mo 1:2")).toEqual([{ file: "b.png" }]);
  });

  it("skips comments", () => {
    const raw = `---
media_attachments:
  # von Hand ergänzt
  "1Mo 1:1":
    - file: "a.png"
---
`;
    expect(readFile(raw).get("1Mo 1:1")).toEqual([{ file: "a.png" }]);
  });

  it("stops at another frontmatter field", () => {
    const raw = `---
media_attachments:
  "1Mo 1:1":
    - file: "a.png"
tags: [studium]
---
`;
    const parsedYaml = readFile(raw);
    expect(parsedYaml.size).toBe(1);
    expect(parsedYaml.get("1Mo 1:1")).toEqual([{ file: "a.png" }]);
  });
});

describe("hasMediaEntry", () => {
  const index = readFile(INDEX);

  it("recognises files that are present", () => {
    expect(hasMediaEntry(index, "1Mo 49:14", "Resources/Files/Gebiet Issachar.png")).toBe(true);
  });

  it("recognises missing ones", () => {
    expect(hasMediaEntry(index, "1Mo 49:14", "andere.png")).toBe(false);
    expect(hasMediaEntry(index, "1Mo 1:1", "a.png")).toBe(false);
  });
});

describe("addMediaEntry", () => {
  it("appends to an existing key", () => {
    const updated = insert(INDEX, "1Mo 49:14", "Resources/Files/neu.jpg", "Neues Bild");
    const index = readFile(updated);
    expect(index.get("1Mo 49:14")).toHaveLength(2);
    expect(index.get("1Mo 49:14")?.[1]).toEqual({
      file: "Resources/Files/neu.jpg",
      title: "Neues Bild",
    });
  });

  it("creates a new key", () => {
    const updated = insert(INDEX, "Psalm 23:1", "Resources/Files/hirte.png");
    expect(readFile(updated).get("Psalm 23:1")).toEqual([
      { file: "Resources/Files/hirte.png" },
    ]);
  });

  it("leaves existing entries untouched", () => {
    const updated = insert(INDEX, "Psalm 23:1", "x.png");
    const index = readFile(updated);
    expect(index.get("1Mo 49:14")).toEqual(readFile(INDEX).get("1Mo 49:14"));
    expect(index.get("Mt 24:14")).toEqual(readFile(INDEX).get("Mt 24:14"));
  });

  it("leaves the text below the frontmatter standing", () => {
    const updated = insert(INDEX, "Psalm 23:1", "x.png");
    expect(updated).toContain("# Medien zur Bibel");
    expect(updated).toContain("Freier Text darunter.");
  });

  it("does not write the same file twice", () => {
    const updated = insert(INDEX, "1Mo 49:14", "Resources/Files/Gebiet Issachar.png");
    expect(updated).toBe(INDEX);
  });

  it("creates frontmatter when there is none", () => {
    const updated = insert("# Nur Text\n", "1Mo 1:1", "a.png", "Titel");
    expect(updated.startsWith("---\n")).toBe(true);
    expect(readFile(updated).get("1Mo 1:1")).toEqual([{ file: "a.png", title: "Titel" }]);
    expect(updated).toContain("# Nur Text");
  });

  it("adds media_attachments to existing frontmatter", () => {
    const updated = insert("---\ntags: [studium]\n---\n\nText.\n", "1Mo 1:1", "a.png");
    expect(updated).toContain("tags: [studium]");
    expect(readFile(updated).get("1Mo 1:1")).toEqual([{ file: "a.png" }]);
    expect(updated).toContain("Text.");
  });

  it("copes with an empty index file", () => {
    const updated = insert(emptyMediaIndex(), "1Mo 49:14", "a.png", "Titel");
    expect(readFile(updated).get("1Mo 49:14")).toEqual([{ file: "a.png", title: "Titel" }]);
  });

  it("survives many insertions in a row", () => {
    let current = emptyMediaIndex();
    for (let i = 1; i <= 10; i++) {
      current = insert(current, `1Mo 1:${i}`, `bild-${i}.png`, `Bild ${i}`);
    }
    const index = readFile(current);
    expect(index.size).toBe(10);
    for (let i = 1; i <= 10; i++) {
      expect(index.get(`1Mo 1:${i}`), `1Mo 1:${i}`).toEqual([
        { file: `bild-${i}.png`, title: `Bild ${i}` },
      ]);
    }
  });

  it("survives many entries under the same key", () => {
    let current = emptyMediaIndex();
    for (let i = 1; i <= 8; i++) {
      current = insert(current, "1Mo 49:14", `bild-${i}.png`);
    }
    expect(readFile(current).get("1Mo 49:14")).toHaveLength(8);
  });

  it("escapes colons and quotes in path and title", () => {
    const updated = insert(emptyMediaIndex(), "1Mo 1:1", "a b: c.png", 'Titel mit "Zitat"');
    const entry = readFile(updated).get("1Mo 1:1")?.[0];
    expect(entry?.file).toBe("a b: c.png");
    expect(entry?.title).toBe('Titel mit "Zitat"');
  });
});

describe("quote", () => {
  it("wraps in double quotes", () => {
    expect(quote("einfach")).toBe('"einfach"');
  });

  it("escapes quotes inside", () => {
    expect(quote('mit "Zitat"')).toBe('"mit \\"Zitat\\""');
  });
});

describe("insertion loses nothing", () => {
  // A hand-maintained file with everything that could go wrong: further
  // frontmatter fields, comments, text beneath.
  const HANDMADE = `---
tags: [studium, medien]
aliases:
  - Medienindex
media_attachments:
  # Von Hand ergänzt, bitte behalten
  "1Mo 49:14":
    - file: "a.png"
      title: "Erstes Bild"
  "Mt 24:14":
    - file: "b.mp3"
erstellt: 2026-01-15
---

# Medien zur Bibel

Eine Erklärung, die stehen bleiben muss.

- eine Liste
- mit Punkten
`;

  it("keeps other frontmatter fields", () => {
    const updated = insert(HANDMADE, "Psalm 23:1", "neu.png");
    expect(updated).toContain("tags: [studium, medien]");
    expect(updated).toContain("- Medienindex");
    expect(updated).toContain("erstellt: 2026-01-15");
  });

  it("keeps comments inside the block", () => {
    const updated = insert(HANDMADE, "Psalm 23:1", "neu.png");
    expect(updated).toContain("# Von Hand ergänzt, bitte behalten");
  });

  it("keeps the text below the frontmatter", () => {
    const updated = insert(HANDMADE, "Psalm 23:1", "neu.png");
    expect(updated).toContain("Eine Erklärung, die stehen bleiben muss.");
    expect(updated).toContain("- eine Liste");
  });

  it("keeps every previous entry", () => {
    const before = readFile(HANDMADE);
    const updated = insert(HANDMADE, "Psalm 23:1", "neu.png");
    const after = readFile(updated);
    for (const [key, entries] of before) {
      expect(after.get(key), key).toEqual(entries);
    }
  });

  it("loses nothing even after fifty insertions", () => {
    let current = HANDMADE;
    const before = readFile(HANDMADE);

    for (let i = 0; i < 50; i++) {
      // Sometimes a new key, sometimes an existing one.
      const key = i % 3 === 0 ? "1Mo 49:14" : `1Mo 1:${i}`;
      current = insert(current, key, `datei-${i}.png`, `Titel ${i}`);
    }

    // The original entries are still in it unchanged …
    const after = readFile(current);
    for (const [key, entries] of before) {
      for (const entry of entries) {
        expect(
          after.get(key)?.some((e) => e.file === entry.file),
          `${key} → ${entry.file}`,
        ).toBe(true);
      }
    }

    // … and every inserted file is findable exactly once.
    const allFiles = [...after.values()].flat().map((e) => e.file);
    for (let i = 0; i < 50; i++) {
      expect(allFiles.filter((d) => d === `datei-${i}.png`), `datei-${i}`).toHaveLength(1);
    }

    // And the rest of the file is still there.
    expect(current).toContain("tags: [studium, medien]");
    expect(current).toContain("# Von Hand ergänzt, bitte behalten");
    expect(current).toContain("Eine Erklärung, die stehen bleiben muss.");
  });

  it("is readable again after the insertion", () => {
    let current = HANDMADE;
    for (let i = 0; i < 10; i++) {
      current = insert(current, `1Mo 2:${i}`, `x-${i}.png`);
      // After every step the file has to be parseable again.
      expect(readFile(current).size, `Schritt ${i}`).toBeGreaterThan(0);
    }
    expect(readFile(current).size).toBe(12);
  });
});

/**
 * An independent oracle.
 *
 * Every check above reads the result back with `parseMediaIndex` — the same
 * module that wrote it. If writer and reader share a misconception about YAML
 * they both stay green and the file is broken anyway. That is exactly what
 * happened: `media_attachments: {}` and a list indented differently by hand
 * produced invalid YAML, and the index file's entire frontmatter became
 * unreadable.
 *
 * Hence a second reader here that knows nothing of this module.
 */
function asYaml(markdown: string): unknown {
  const yaml = frontmatterOf(markdown);
  expect(yaml, "no frontmatter produced").not.toBeNull();
  return yamlLoad(yaml as string);
}

describe("the result is real YAML", () => {
  const cases: [string, string][] = [
    ["leere Datei", ""],
    ["Datei ohne Frontmatter", "# Titel\n\nFliesstext"],
    ["Frontmatter ohne media_attachments", "---\ntags:\n  - bibel\n---\n\nText"],
    ["leerer Block", "---\nmedia_attachments:\n---\n"],
    [
      "vorhandener Schlüssel",
      '---\nmedia_attachments:\n  "1Mo 49:14":\n    - file: "a.png"\n---\n',
    ],
    [
      "anderer Schlüssel daneben",
      '---\nmedia_attachments:\n  "Mt 24:14":\n    - file: "a.png"\ntags:\n  - x\n---\n',
    ],
    [
      "leere Fluss-Abbildung",
      "---\nmedia_attachments: {}\ntags:\n  - bibel\n---\n\nText",
    ],
    [
      "von Hand mit sechs Leerzeichen eingerückt",
      '---\nmedia_attachments:\n  "1Mo 49:14":\n      - file: "a.png"\n---\n',
    ],
    [
      "Kommentar im Block",
      '---\nmedia_attachments:\n  # meine Notiz\n  "1Mo 49:14":\n    - file: "a.png"\n---\n',
    ],
    [
      "Leerzeile im Block",
      '---\nmedia_attachments:\n  "1Mo 49:14":\n    - file: "a.png"\n\n  "Mt 24:14":\n    - file: "b.png"\n---\n',
    ],
  ];

  it.each(cases)("bleibt gültiges YAML: %s", (_name, before) => {
    const after = insert(before, "1Mo 49:14", "neu.png", "Neu");
    expect(() => asYaml(after)).not.toThrow();
  });

  it.each(cases)("und der Eintrag steht wirklich drin: %s", (_name, before) => {
    const after = insert(before, "1Mo 49:14", "neu.png", "Neu");
    const parsedYaml = asYaml(after) as Record<string, unknown>;
    const block = parsedYaml.media_attachments as Record<string, unknown>;
    expect(block["1Mo 49:14"]).toContainEqual({ file: "neu.png", title: "Neu" });
  });

  it("loses no other frontmatter fields", () => {
    const before = "---\nmedia_attachments: {}\ntags:\n  - bibel\nalias: Medien\n---\n\nText";
    const parsedYaml = asYaml(insert(before, "1Mo 49:14", "neu.png")) as Record<string, unknown>;
    expect(parsedYaml.tags).toEqual(["bibel"]);
    expect(parsedYaml.alias).toBe("Medien");
  });

  it("stays valid YAML even after twenty insertions", () => {
    let file = "---\nmedia_attachments:\n---\n";
    for (let n = 0; n < 20; n++) {
      file = insert(file, `1Mo 49:${(n % 5) + 1}`, `bild-${n}.png`, `Bild ${n}`);
    }
    const block = (asYaml(file) as Record<string, unknown>).media_attachments as Record<
      string,
      unknown[]
    >;
    expect(Object.keys(block)).toHaveLength(5);
    expect(Object.values(block).flat()).toHaveLength(20);
  });

  it("does not touch a non-empty flow mapping at all", () => {
    // The line-by-line inserter cannot safely extend this form. Better leave
    // it unchanged than take the frontmatter apart; the adapter reports it to
    // the user.
    const before = '---\nmedia_attachments: { "1Mo 1:1": [] }\n---\n';
    expect(insert(before, "1Mo 49:14", "neu.png")).toBe(before);
  });
});

/**
 * Hand-written forms.
 *
 * The README explicitly invites extending the index by hand — but only forms
 * the plugin produces itself had been checked. Two silent bugs sat exactly
 * there: an entry with `title` before `file` was invisible to the old
 * home-made reader, and a key in long form got a second block beside it. Both
 * times the file then appeared twice in the study pane.
 */
describe("hand-written entries", () => {
  it("reads an entry where title comes before file", () => {
    const raw = [
      "---",
      "media_attachments:",
      '  "1Mo 49:14":',
      '    - title: "Karte"',
      '      file: "karte.png"',
      "---",
      "",
    ].join("\n");
    expect(readFile(raw).get("1Mo 49:14")).toEqual([{ file: "karte.png", title: "Karte" }]);
  });

  it("does not enter a file written that way a second time", () => {
    const raw = [
      "---",
      "media_attachments:",
      '  "1Mo 49:14":',
      '    - title: "Karte"',
      '      file: "karte.png"',
      "---",
      "",
    ].join("\n");
    expect(insert(raw, "1Mo 49:14", "karte.png", "Karte")).toBe(raw);
  });

  it("reads an entry that is just the filename", () => {
    const raw = '---\nmedia_attachments:\n  "1Mo 49:14":\n    - karte.png\n---\n';
    expect(readFile(raw).get("1Mo 49:14")).toEqual([{ file: "karte.png" }]);
  });

  it("reads a single entry with no list", () => {
    const raw = '---\nmedia_attachments:\n  "1Mo 49:14":\n    file: karte.png\n---\n';
    expect(readFile(raw).get("1Mo 49:14")).toEqual([{ file: "karte.png" }]);
  });

  it("reads a key indented by more than four spaces", () => {
    // The line-by-line reader missed this — its pattern allowed only 1 to 4.
    const raw = [
      "---",
      "media_attachments:",
      '      "1Mo 49:14":',
      '        - file: "karte.png"',
      "---",
      "",
    ].join("\n");
    expect(readFile(raw).get("1Mo 49:14")).toEqual([{ file: "karte.png" }]);
  });

  it("skips broken entries instead of dropping the whole index", () => {
    const raw = [
      "---",
      "media_attachments:",
      '  "1Mo 49:14":',
      "    - file: 42",
      '    - file: "gut.png"',
      "    - nichts: hier",
      "---",
      "",
    ].join("\n");
    expect(readFile(raw).get("1Mo 49:14")).toEqual([{ file: "gut.png" }]);
  });

  it("stays empty for frontmatter without media_attachments", () => {
    expect(readFile("---\ntags: [x]\n---\n").size).toBe(0);
    expect(readFile("Nur Text.").size).toBe(0);
  });
});

describe("keys that mean the same verse", () => {
  // This is how the adapter canonicalises: through the reference parser.
  // Rebuilt here so the core itself need not know any book names.
  const sameVerse = (a: string, b: string) => a.replace(/1\. Mose/, "1Mo") === b.replace(/1\. Mose/, "1Mo");

  const LANGFORM = [
    "---",
    "media_attachments:",
    '  "1. Mose 49:14":',
    '    - file: "karte.png"',
    "---",
    "",
  ].join("\n");

  it("recognises the file under a differently written key", () => {
    expect(hasMediaEntry(readFile(LANGFORM), "1Mo 49:14", "karte.png", sameVerse)).toBe(true);
  });

  it("creates no second block for the same verse", () => {
    expect(addMediaEntry(LANGFORM, readFile(LANGFORM), "1Mo 49:14", "karte.png", "Karte", sameVerse)).toBe(
      LANGFORM,
    );
  });

  it("appends a new file to the existing block rather than beside it", () => {
    const updated = addMediaEntry(LANGFORM, readFile(LANGFORM), "1Mo 49:14", "zweite.png", "Zweite", sameVerse);
    const parsedYaml = asYaml(updated) as { media_attachments: Record<string, unknown[]> };

    expect(Object.keys(parsedYaml.media_attachments), "only one key").toEqual(["1. Mose 49:14"]);
    expect(parsedYaml.media_attachments["1. Mose 49:14"]).toHaveLength(2);
  });

  it("with no comparison function it stays character equality", () => {
    expect(hasMediaEntry(readFile(LANGFORM), "1Mo 49:14", "karte.png")).toBe(false);
  });
});

describe("removeMediaEntry", () => {
  it("removes an entry written by hand as a bare file name, as it finds it", () => {
    const original = ["---", "media_attachments:", '  "Mt 24:14":', "    - file: karte.png", '    - file: "Resources/b.pdf"', "---", ""].join("\n");
    const result = removeMediaEntry(original, readFile(original), "Mt 24:14", "Resources/Files/karte.png");
    expect(result).not.toBe(original);
    expect(readFile(result).get("Mt 24:14")).toEqual([{ file: "Resources/b.pdf" }]);
  });

  it("finds the entry under a second key that means the same verse", () => {
    const sameVerse = (a: string, b: string) => a.replace(/1\. Mose /, "1Mo ") === b.replace(/1\. Mose /, "1Mo ");
    const original = [
      "---",
      "media_attachments:",
      '  "1. Mose 49:14":',
      '    - file: "a.png"',
      '  "1Mo 49:14":',
      '    - file: "b.png"',
      "---",
      "",
    ].join("\n");
    const result = removeMediaEntry(original, readFile(original), "1Mo 49:14", "b.png", sameVerse);
    const after = readFile(result);
    expect(after.get("1. Mose 49:14")).toEqual([{ file: "a.png" }]);
    expect(after.has("1Mo 49:14")).toBe(false);
  });

  it("removes a single entry and leaves the verse's other entries standing", () => {
    const original = [
      "---",
      "media_attachments:",
      '  "Mt 24:14":',
      '    - file: "Resources/Files/predigtwerk.mp3"',
      '      title: "Weltweiter Predigtbericht"',
      '    - file: "Resources/Files/karte.pdf"',
      "---",
      "",
    ].join("\n");

    const result = removeMediaEntry(
      original,
      readFile(original),
      "Mt 24:14",
      "Resources/Files/predigtwerk.mp3",
    );

    const parsedYaml = readFile(result);
    expect(parsedYaml.get("Mt 24:14")).toEqual([{ file: "Resources/Files/karte.pdf" }]);
  });

  it("removes the verse key entirely when it was the only entry", () => {
    const original = [
      "---",
      "media_attachments:",
      '  "1Mo 49:14":',
      '    - file: "karte.png"',
      '  "Mt 24:14":',
      '    - file: "predigt.mp3"',
      "---",
      "",
    ].join("\n");

    const result = removeMediaEntry(
      original,
      readFile(original),
      "1Mo 49:14",
      "karte.png",
    );

    const parsedYaml = readFile(result);
    expect(parsedYaml.has("1Mo 49:14")).toBe(false);
    expect(parsedYaml.has("Mt 24:14")).toBe(true);
  });

  it("leaves the file untouched when it is not in the index at all", () => {
    const original = [
      "---",
      "media_attachments:",
      '  "1Mo 49:14":',
      '    - file: "karte.png"',
      "---",
      "",
    ].join("\n");

    const result = removeMediaEntry(
      original,
      readFile(original),
      "1Mo 49:14",
      "nicht-da.png",
    );

    expect(result).toBe(original);
  });

  it("removes an entry written as a mapping under the key, without a list dash", () => {
    const original = [
      "---",
      "media_attachments:",
      '  "1Mo 49:14":',
      '    file: "karte.png"',
      '    title: "Karte"',
      '  "Mt 24:14":',
      '    - file: "predigt.mp3"',
      "---",
      "",
    ].join("\n");
    expect(readFile(original).get("1Mo 49:14"), "the reader sees it").toEqual([
      { file: "karte.png", title: "Karte" },
    ]);

    const result = removeMediaEntry(original, readFile(original), "1Mo 49:14", "karte.png");

    const parsed = readFile(result);
    expect(parsed.has("1Mo 49:14")).toBe(false);
    expect(parsed.get("Mt 24:14")).toEqual([{ file: "predigt.mp3" }]);
  });

  it("keeps a comment and a blank line that follow the verse's only entry", () => {
    const original = [
      "---",
      "media_attachments:",
      '  "1Mo 49:14":',
      '    - file: "karte.png"',
      "",
      "  # Neues Testament",
      '  "Mt 24:14":',
      '    - file: "predigt.mp3"',
      "---",
      "",
    ].join("\n");

    const result = removeMediaEntry(original, readFile(original), "1Mo 49:14", "karte.png");

    expect(result).toBe(
      [
        "---",
        "media_attachments:",
        "",
        "  # Neues Testament",
        '  "Mt 24:14":',
        '    - file: "predigt.mp3"',
        "---",
        "",
      ].join("\n"),
    );
  });

  it("still removes an entry with the title before the file, and one that is a bare path", () => {
    const original = [
      "---",
      "media_attachments:",
      '  "1Mo 49:14":',
      '    - title: "Karte"',
      '      file: "karte.png"',
      "    - bild.png",
      '    - file: "rest.pdf"',
      "---",
      "",
    ].join("\n");

    const first = removeMediaEntry(original, readFile(original), "1Mo 49:14", "karte.png");
    expect(readFile(first).get("1Mo 49:14")?.map((e) => e.file)).toEqual(["bild.png", "rest.pdf"]);

    const second = removeMediaEntry(first, readFile(first), "1Mo 49:14", "bild.png");
    expect(readFile(second).get("1Mo 49:14")?.map((e) => e.file)).toEqual(["rest.pdf"]);
  });

  it("leaves the text unchanged for a flow entry it cannot handle", () => {
    const original = [
      "---",
      "media_attachments:",
      '  "1Mo 49:14":',
      '    - {file: "karte.png", title: "Karte"}',
      "---",
      "",
    ].join("\n");
    expect(readFile(original).get("1Mo 49:14"), "the reader sees it").toHaveLength(1);

    const result = removeMediaEntry(original, readFile(original), "1Mo 49:14", "karte.png");

    expect(result).toBe(original);
  });

  it("preserves inline sibling verse keys when adding or removing another verse", () => {
    const original = [
      "---",
      "media_attachments:",
      '  "Mt 24:14": []',
      '  "1Mo 49:14":',
      '    - file: "karte.png"',
      "---",
      "",
    ].join("\n");

    const added = insert(original, "Ps 23:1", "hirte.png", "  ");
    const parsedAdded = asYaml(added) as { media_attachments: Record<string, unknown> };
    expect(parsedAdded.media_attachments["Mt 24:14"]).toEqual([]);
    expect(parsedAdded.media_attachments["1Mo 49:14"]).toEqual([{ file: "karte.png" }]);
    expect(parsedAdded.media_attachments["Ps 23:1"]).toEqual([{ file: "hirte.png" }]);

    const removed = removeMediaEntry(added, readFile(added), "1Mo 49:14", "karte.png");
    const parsedRemoved = asYaml(removed) as { media_attachments: Record<string, unknown> };
    expect(parsedRemoved.media_attachments["Mt 24:14"]).toEqual([]);
    expect(parsedRemoved.media_attachments["1Mo 49:14"]).toBeUndefined();
    expect(parsedRemoved.media_attachments["Ps 23:1"]).toEqual([{ file: "hirte.png" }]);
  });

  it("removes entries with trailing YAML comments and handles UTF-8 BOM frontmatter", () => {
    const original = [
      "\uFEFF---",
      "media_attachments:",
      '  "1Mo 49:14":',
      '    - file: "karte.png" # Kommentar',
      '    - file: "zweite.png"',
      "---",
      "",
    ].join("\n");

    expect(readFile(original).get("1Mo 49:14")?.map((e) => e.file)).toEqual(["karte.png", "zweite.png"]);
    const removed = removeMediaEntry(original, readFile(original), "1Mo 49:14", "/karte.png");
    expect(readFile(removed).get("1Mo 49:14")).toEqual([{ file: "zweite.png" }]);
  });
});
