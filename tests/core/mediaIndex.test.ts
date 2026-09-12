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
  zitiere,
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
 * Lesen wie der Adapter: erst ein echter YAML-Leser, dann die Struktur
 * durchsehen. `readMediaAttachments` bekommt nie Markdown zu Gesicht.
 */
function readFile(markdown: string): Map<string, MediaEntry[]> {
  const yaml = frontmatterOf(markdown);
  return readMediaAttachments(yaml === null ? null : yamlLoad(yaml));
}

/**
 * Einfügen wie der Adapter: erst lesen, dann einfügen.
 *
 * Der Schreiber ermittelt nicht selbst, was schon dasteht — das ist der Kern
 * der Sache. Ein Schreiber, der sein eigenes Lesen bestätigt, bestätigt nur,
 * dass beide dieselbe Fehlvorstellung haben.
 */
function insert(markdown: string, schluessel: string, file: string, titel?: string): string {
  return addMediaEntry(markdown, readFile(markdown), schluessel, file, titel);
}

describe("mediaKind", () => {
  it("erkennt Bilder", () => {
    for (const e of ["png", "jpg", "jpeg", "gif", "webp", "svg", "avif"]) {
      expect(mediaKind(`x.${e}`), e).toBe("image");
    }
  });

  it("erkennt Audio, Video und PDF", () => {
    expect(mediaKind("x.mp3")).toBe("audio");
    expect(mediaKind("x.m4a")).toBe("audio");
    expect(mediaKind("x.mp4")).toBe("video");
    expect(mediaKind("x.pdf")).toBe("pdf");
  });

  it("kümmert sich nicht um Gross- und Kleinschreibung", () => {
    expect(mediaKind("Bild.PNG")).toBe("image");
  });

  it("gibt bei Unbekanntem 'other' zurück", () => {
    expect(mediaKind("x.zip")).toBe("other");
    expect(mediaKind("ohne-endung")).toBe("other");
  });

  it("lässt sich von Punkten im Pfad nicht täuschen", () => {
    expect(mediaKind("Resources/1. Mose/bild.png")).toBe("image");
  });
});

describe("fallbackTitle", () => {
  it("nimmt den Dateinamen ohne Endung", () => {
    expect(fallbackTitle("Resources/Files/Gebiet Issachar.png")).toBe("Gebiet Issachar");
  });

  it("verträgt einen Pfad ohne Ordner", () => {
    expect(fallbackTitle("bild.jpg")).toBe("bild");
  });
});

describe("parseMediaIndex", () => {
  const index = readFile(INDEX);

  it("liest alle Versschlüssel", () => {
    expect([...index.keys()]).toEqual(["1Mo 49:14", "Mt 24:14"]);
  });

  it("liest Datei und Titel", () => {
    expect(index.get("1Mo 49:14")).toEqual([
      { file: "Resources/Files/Gebiet Issachar.png", title: "Karte des Zuteilungsgebiets" },
    ]);
  });

  it("liest mehrere Einträge unter einem Schlüssel", () => {
    expect(index.get("Mt 24:14")).toHaveLength(2);
  });

  it("verträgt einen Eintrag ohne Titel", () => {
    expect(index.get("Mt 24:14")?.[1]).toEqual({ file: "Resources/Files/karte.pdf" });
  });

  it("gibt bei fehlendem Frontmatter nichts zurück", () => {
    expect(readFile("Nur Text.").size).toBe(0);
    expect(readFile("").size).toBe(0);
  });

  it("gibt bei Frontmatter ohne media_attachments nichts zurück", () => {
    expect(readFile("---\ntags: [x]\n---\n").size).toBe(0);
  });

  it("verträgt einfache Anführungszeichen und fehlende", () => {
    const raw = `---
media_attachments:
  '1Mo 1:1':
    - file: 'a.png'
  1Mo 1:2:
    - file: b.png
---
`;
    const gelesen = readFile(raw);
    expect(gelesen.get("1Mo 1:1")).toEqual([{ file: "a.png" }]);
    expect(gelesen.get("1Mo 1:2")).toEqual([{ file: "b.png" }]);
  });

  it("überspringt Kommentare", () => {
    const raw = `---
media_attachments:
  # von Hand ergänzt
  "1Mo 1:1":
    - file: "a.png"
---
`;
    expect(readFile(raw).get("1Mo 1:1")).toEqual([{ file: "a.png" }]);
  });

  it("hört bei einem anderen Frontmatter-Feld auf", () => {
    const raw = `---
media_attachments:
  "1Mo 1:1":
    - file: "a.png"
tags: [studium]
---
`;
    const gelesen = readFile(raw);
    expect(gelesen.size).toBe(1);
    expect(gelesen.get("1Mo 1:1")).toEqual([{ file: "a.png" }]);
  });
});

describe("hasMediaEntry", () => {
  const index = readFile(INDEX);

  it("erkennt vorhandene Dateien", () => {
    expect(hasMediaEntry(index, "1Mo 49:14", "Resources/Files/Gebiet Issachar.png")).toBe(true);
  });

  it("erkennt fehlende", () => {
    expect(hasMediaEntry(index, "1Mo 49:14", "andere.png")).toBe(false);
    expect(hasMediaEntry(index, "1Mo 1:1", "a.png")).toBe(false);
  });
});

describe("addMediaEntry", () => {
  it("hängt an einen bestehenden Schlüssel an", () => {
    const updated = insert(INDEX, "1Mo 49:14", "Resources/Files/neu.jpg", "Neues Bild");
    const index = readFile(updated);
    expect(index.get("1Mo 49:14")).toHaveLength(2);
    expect(index.get("1Mo 49:14")?.[1]).toEqual({
      file: "Resources/Files/neu.jpg",
      title: "Neues Bild",
    });
  });

  it("legt einen neuen Schlüssel an", () => {
    const updated = insert(INDEX, "Psalm 23:1", "Resources/Files/hirte.png");
    expect(readFile(updated).get("Psalm 23:1")).toEqual([
      { file: "Resources/Files/hirte.png" },
    ]);
  });

  it("lässt bestehende Einträge unangetastet", () => {
    const updated = insert(INDEX, "Psalm 23:1", "x.png");
    const index = readFile(updated);
    expect(index.get("1Mo 49:14")).toEqual(readFile(INDEX).get("1Mo 49:14"));
    expect(index.get("Mt 24:14")).toEqual(readFile(INDEX).get("Mt 24:14"));
  });

  it("lässt den Text unter dem Frontmatter stehen", () => {
    const updated = insert(INDEX, "Psalm 23:1", "x.png");
    expect(updated).toContain("# Medien zur Bibel");
    expect(updated).toContain("Freier Text darunter.");
  });

  it("schreibt dieselbe Datei nicht zweimal", () => {
    const updated = insert(INDEX, "1Mo 49:14", "Resources/Files/Gebiet Issachar.png");
    expect(updated).toBe(INDEX);
  });

  it("legt Frontmatter an, wenn keines da ist", () => {
    const updated = insert("# Nur Text\n", "1Mo 1:1", "a.png", "Titel");
    expect(updated.startsWith("---\n")).toBe(true);
    expect(readFile(updated).get("1Mo 1:1")).toEqual([{ file: "a.png", title: "Titel" }]);
    expect(updated).toContain("# Nur Text");
  });

  it("ergänzt media_attachments in vorhandenem Frontmatter", () => {
    const updated = insert("---\ntags: [studium]\n---\n\nText.\n", "1Mo 1:1", "a.png");
    expect(updated).toContain("tags: [studium]");
    expect(readFile(updated).get("1Mo 1:1")).toEqual([{ file: "a.png" }]);
    expect(updated).toContain("Text.");
  });

  it("kommt mit einer leeren Indexdatei zurecht", () => {
    const updated = insert(emptyMediaIndex(), "1Mo 49:14", "a.png", "Titel");
    expect(readFile(updated).get("1Mo 49:14")).toEqual([{ file: "a.png", title: "Titel" }]);
  });

  it("überlebt viele Einfügungen hintereinander", () => {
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

  it("überlebt viele Einträge unter demselben Schlüssel", () => {
    let current = emptyMediaIndex();
    for (let i = 1; i <= 8; i++) {
      current = insert(current, "1Mo 49:14", `bild-${i}.png`);
    }
    expect(readFile(current).get("1Mo 49:14")).toHaveLength(8);
  });

  it("schützt Doppelpunkte und Anführungszeichen in Pfad und Titel", () => {
    const updated = insert(emptyMediaIndex(), "1Mo 1:1", "a b: c.png", 'Titel mit "Zitat"');
    const entry = readFile(updated).get("1Mo 1:1")?.[0];
    expect(entry?.file).toBe("a b: c.png");
    expect(entry?.title).toBe('Titel mit "Zitat"');
  });
});

describe("zitiere", () => {
  it("umschliesst mit doppelten Anführungszeichen", () => {
    expect(zitiere("einfach")).toBe('"einfach"');
  });

  it("schützt enthaltene Anführungszeichen", () => {
    expect(zitiere('mit "Zitat"')).toBe('"mit \\"Zitat\\""');
  });
});

describe("Einfügen verliert nichts", () => {
  // Eine from Hand gepflegte Datei mit allem, was schiefgehen könnte:
  // weitere Frontmatter-Felder, Kommentare, Text darunter.
  const HANDGEMACHT = `---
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

  it("behält andere Frontmatter-Felder", () => {
    const updated = insert(HANDGEMACHT, "Psalm 23:1", "neu.png");
    expect(updated).toContain("tags: [studium, medien]");
    expect(updated).toContain("- Medienindex");
    expect(updated).toContain("erstellt: 2026-01-15");
  });

  it("behält Kommentare im Block", () => {
    const updated = insert(HANDGEMACHT, "Psalm 23:1", "neu.png");
    expect(updated).toContain("# Von Hand ergänzt, bitte behalten");
  });

  it("behält den Text unter dem Frontmatter", () => {
    const updated = insert(HANDGEMACHT, "Psalm 23:1", "neu.png");
    expect(updated).toContain("Eine Erklärung, die stehen bleiben muss.");
    expect(updated).toContain("- eine Liste");
  });

  it("behält alle bisherigen Einträge", () => {
    const before = readFile(HANDGEMACHT);
    const updated = insert(HANDGEMACHT, "Psalm 23:1", "neu.png");
    const after = readFile(updated);
    for (const [schluessel, eintraege] of before) {
      expect(after.get(schluessel), schluessel).toEqual(eintraege);
    }
  });

  it("verliert auch nach fünfzig Einfügungen nichts", () => {
    let current = HANDGEMACHT;
    const before = readFile(HANDGEMACHT);

    for (let i = 0; i < 50; i++) {
      // Mal ein neuer Schlüssel, mal ein bestehender.
      const schluessel = i % 3 === 0 ? "1Mo 49:14" : `1Mo 1:${i}`;
      current = insert(current, schluessel, `datei-${i}.png`, `Titel ${i}`);
    }

    // Die Ausgangseinträge stehen unverändert drin …
    const after = readFile(current);
    for (const [schluessel, eintraege] of before) {
      for (const entry of eintraege) {
        expect(
          after.get(schluessel)?.some((e) => e.file === entry.file),
          `${schluessel} → ${entry.file}`,
        ).toBe(true);
      }
    }

    // … und jede eingefügte Datei ist genau einmal auffindbar.
    const alleDateien = [...after.values()].flat().map((e) => e.file);
    for (let i = 0; i < 50; i++) {
      expect(alleDateien.filter((d) => d === `datei-${i}.png`), `datei-${i}`).toHaveLength(1);
    }

    // Und der Rest der Datei ist immer noch da.
    expect(current).toContain("tags: [studium, medien]");
    expect(current).toContain("# Von Hand ergänzt, bitte behalten");
    expect(current).toContain("Eine Erklärung, die stehen bleiben muss.");
  });

  it("bleibt nach dem Einfügen wieder lesbar", () => {
    let current = HANDGEMACHT;
    for (let i = 0; i < 10; i++) {
      current = insert(current, `1Mo 2:${i}`, `x-${i}.png`);
      // Nach jedem Schritt muss die Datei erneut parsebar sein.
      expect(readFile(current).size, `Schritt ${i}`).toBeGreaterThan(0);
    }
    expect(readFile(current).size).toBe(12);
  });
});

/**
 * Unabhängiges Orakel.
 *
 * Alle Prüfungen darüber lesen das Ergebnis mit `parseMediaIndex` zurück —
 * also mit demselben Modul, das es written hat. Teilen Schreiber und
 * Leser eine Fehlvorstellung from YAML, bleiben sie grün und die Datei ist
 * trotzdem kaputt. Genau das ist passiert: `media_attachments: {}` und eine
 * from Hand abweichend eingerückte Liste erzeugten ungültiges YAML, und die
 * gesamte Frontmatter der Indexdatei wurde damit unlesbar.
 *
 * Deshalb hier ein zweiter Leser, der nichts from diesem Modul weiss.
 */
function asYaml(markdown: string): unknown {
  const yaml = frontmatterOf(markdown);
  expect(yaml, "keine Frontmatter entstanden").not.toBeNull();
  return yamlLoad(yaml as string);
}

describe("Das Ergebnis ist echtes YAML", () => {
  const faelle: [string, string][] = [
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

  it.each(faelle)("bleibt gültiges YAML: %s", (_name, before) => {
    const after = insert(before, "1Mo 49:14", "neu.png", "Neu");
    expect(() => asYaml(after)).not.toThrow();
  });

  it.each(faelle)("und der Eintrag steht wirklich drin: %s", (_name, before) => {
    const after = insert(before, "1Mo 49:14", "neu.png", "Neu");
    const gelesen = asYaml(after) as Record<string, unknown>;
    const block = gelesen.media_attachments as Record<string, unknown>;
    expect(block["1Mo 49:14"]).toContainEqual({ file: "neu.png", title: "Neu" });
  });

  it("verliert keine anderen Frontmatter-Felder", () => {
    const before = "---\nmedia_attachments: {}\ntags:\n  - bibel\nalias: Medien\n---\n\nText";
    const gelesen = asYaml(insert(before, "1Mo 49:14", "neu.png")) as Record<string, unknown>;
    expect(gelesen.tags).toEqual(["bibel"]);
    expect(gelesen.alias).toBe("Medien");
  });

  it("bleibt auch nach zwanzig Einfügungen gültiges YAML", () => {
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

  it("fasst eine nicht-leere Fluss-Abbildung gar nicht erst an", () => {
    // Diese Form kann der zeilenweise Einfüger nicht sicher ergänzen. Lieber
    // unverändert lassen, als die Frontmatter zu zerlegen; der Adapter meldet
    // das dem Nutzer.
    const before = '---\nmedia_attachments: { "1Mo 1:1": [] }\n---\n';
    expect(insert(before, "1Mo 49:14", "neu.png")).toBe(before);
  });
});

/**
 * Von Hand geschriebene Formen.
 *
 * Das README lädt ausdrücklich dazu ein, den Index from Hand zu ergänzen —
 * geprüft wurden bisher aber nur Formen, die das Plugin selbst erzeugt. Genau
 * dort sassen zwei stille Fehler: ein Eintrag mit `title` vor `file` war für
 * den alten, selbstgebauten Leser unsichtbar, und ein Schlüssel in Langform
 * bekam einen zweiten Block daneben. Beide Male stand die Datei danach
 * zweimal im Studienbereich.
 */
describe("Von Hand geschriebene Einträge", () => {
  it("liest einen Eintrag, bei dem title vor file steht", () => {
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

  it("trägt eine so notierte Datei kein zweites Mal ein", () => {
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

  it("liest einen Eintrag, der nur aus dem Dateinamen besteht", () => {
    const raw = '---\nmedia_attachments:\n  "1Mo 49:14":\n    - karte.png\n---\n';
    expect(readFile(raw).get("1Mo 49:14")).toEqual([{ file: "karte.png" }]);
  });

  it("liest einen einzelnen Eintrag ohne Liste", () => {
    const raw = '---\nmedia_attachments:\n  "1Mo 49:14":\n    file: karte.png\n---\n';
    expect(readFile(raw).get("1Mo 49:14")).toEqual([{ file: "karte.png" }]);
  });

  it("liest einen Schlüssel, der mit mehr als vier Leerzeichen eingerückt ist", () => {
    // Dem zeilenweisen Leser entging das — sein Muster liess nur 1 to 4 zu.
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

  it("übergeht kaputte Einträge, statt den ganzen Index fallen zu lassen", () => {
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

  it("bleibt bei einer Frontmatter ohne media_attachments leer", () => {
    expect(readFile("---\ntags: [x]\n---\n").size).toBe(0);
    expect(readFile("Nur Text.").size).toBe(0);
  });
});

describe("Schlüssel, die denselben Vers meinen", () => {
  // So kanonisiert der Adapter: über den Referenz-Parser. Hier nachgebaut,
  // damit der Kern selbst keine Buchnamen kennen muss.
  const sameVerse = (a: string, b: string) => a.replace(/1\. Mose/, "1Mo") === b.replace(/1\. Mose/, "1Mo");

  const LANGFORM = [
    "---",
    "media_attachments:",
    '  "1. Mose 49:14":',
    '    - file: "karte.png"',
    "---",
    "",
  ].join("\n");

  it("erkennt die Datei unter einem anders geschriebenen Schlüssel", () => {
    expect(hasMediaEntry(readFile(LANGFORM), "1Mo 49:14", "karte.png", sameVerse)).toBe(true);
  });

  it("legt keinen zweiten Block für denselben Vers an", () => {
    expect(addMediaEntry(LANGFORM, readFile(LANGFORM), "1Mo 49:14", "karte.png", "Karte", sameVerse)).toBe(
      LANGFORM,
    );
  });

  it("hängt eine neue Datei an den vorhandenen Block statt daneben", () => {
    const updated = addMediaEntry(LANGFORM, readFile(LANGFORM), "1Mo 49:14", "zweite.png", "Zweite", sameVerse);
    const gelesen = asYaml(updated) as { media_attachments: Record<string, unknown[]> };

    expect(Object.keys(gelesen.media_attachments), "nur ein Schlüssel").toEqual(["1. Mose 49:14"]);
    expect(gelesen.media_attachments["1. Mose 49:14"]).toHaveLength(2);
  });

  it("ohne Vergleichsfunktion bleibt es bei Zeichengleichheit", () => {
    expect(hasMediaEntry(readFile(LANGFORM), "1Mo 49:14", "karte.png")).toBe(false);
  });
});

describe("removeMediaEntry", () => {
  it("entfernt einen einzelnen Eintrag und lässt andere Einträge desselben Verses stehen", () => {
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

    const ergebnis = removeMediaEntry(
      original,
      readFile(original),
      "Mt 24:14",
      "Resources/Files/predigtwerk.mp3",
    );

    const gelesen = readFile(ergebnis);
    expect(gelesen.get("Mt 24:14")).toEqual([{ file: "Resources/Files/karte.pdf" }]);
  });

  it("entfernt den Versschlüssel komplett, wenn es der einzige Eintrag war", () => {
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

    const ergebnis = removeMediaEntry(
      original,
      readFile(original),
      "1Mo 49:14",
      "karte.png",
    );

    const gelesen = readFile(ergebnis);
    expect(gelesen.has("1Mo 49:14")).toBe(false);
    expect(gelesen.has("Mt 24:14")).toBe(true);
  });

  it("lässt die Datei unangetastet, wenn die Datei gar nicht im Index steht", () => {
    const original = [
      "---",
      "media_attachments:",
      '  "1Mo 49:14":',
      '    - file: "karte.png"',
      "---",
      "",
    ].join("\n");

    const ergebnis = removeMediaEntry(
      original,
      readFile(original),
      "1Mo 49:14",
      "nicht-da.png",
    );

    expect(ergebnis).toBe(original);
  });
});
