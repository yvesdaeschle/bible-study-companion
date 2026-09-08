import { describe, it, expect } from "vitest";
import { load as yamlLoad } from "js-yaml";
import {
  parseMediaIndex,
  addMediaEntry,
  hasMediaEntry,
  mediaKind,
  fallbackTitle,
  emptyMediaIndex,
  zitiere,
  frontmatterOf,
} from "./mediaIndex";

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
  const index = parseMediaIndex(INDEX);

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
    expect(parseMediaIndex("Nur Text.").size).toBe(0);
    expect(parseMediaIndex("").size).toBe(0);
  });

  it("gibt bei Frontmatter ohne media_attachments nichts zurück", () => {
    expect(parseMediaIndex("---\ntags: [x]\n---\n").size).toBe(0);
  });

  it("verträgt einfache Anführungszeichen und fehlende", () => {
    const roh = `---
media_attachments:
  '1Mo 1:1':
    - file: 'a.png'
  1Mo 1:2:
    - file: b.png
---
`;
    const gelesen = parseMediaIndex(roh);
    expect(gelesen.get("1Mo 1:1")).toEqual([{ file: "a.png" }]);
    expect(gelesen.get("1Mo 1:2")).toEqual([{ file: "b.png" }]);
  });

  it("überspringt Kommentare", () => {
    const roh = `---
media_attachments:
  # von Hand ergänzt
  "1Mo 1:1":
    - file: "a.png"
---
`;
    expect(parseMediaIndex(roh).get("1Mo 1:1")).toEqual([{ file: "a.png" }]);
  });

  it("hört bei einem anderen Frontmatter-Feld auf", () => {
    const roh = `---
media_attachments:
  "1Mo 1:1":
    - file: "a.png"
tags: [studium]
---
`;
    const gelesen = parseMediaIndex(roh);
    expect(gelesen.size).toBe(1);
    expect(gelesen.get("1Mo 1:1")).toEqual([{ file: "a.png" }]);
  });
});

describe("hasMediaEntry", () => {
  const index = parseMediaIndex(INDEX);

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
    const neu = addMediaEntry(INDEX, "1Mo 49:14", "Resources/Files/neu.jpg", "Neues Bild");
    const index = parseMediaIndex(neu);
    expect(index.get("1Mo 49:14")).toHaveLength(2);
    expect(index.get("1Mo 49:14")?.[1]).toEqual({
      file: "Resources/Files/neu.jpg",
      title: "Neues Bild",
    });
  });

  it("legt einen neuen Schlüssel an", () => {
    const neu = addMediaEntry(INDEX, "Psalm 23:1", "Resources/Files/hirte.png");
    expect(parseMediaIndex(neu).get("Psalm 23:1")).toEqual([
      { file: "Resources/Files/hirte.png" },
    ]);
  });

  it("lässt bestehende Einträge unangetastet", () => {
    const neu = addMediaEntry(INDEX, "Psalm 23:1", "x.png");
    const index = parseMediaIndex(neu);
    expect(index.get("1Mo 49:14")).toEqual(parseMediaIndex(INDEX).get("1Mo 49:14"));
    expect(index.get("Mt 24:14")).toEqual(parseMediaIndex(INDEX).get("Mt 24:14"));
  });

  it("lässt den Text unter dem Frontmatter stehen", () => {
    const neu = addMediaEntry(INDEX, "Psalm 23:1", "x.png");
    expect(neu).toContain("# Medien zur Bibel");
    expect(neu).toContain("Freier Text darunter.");
  });

  it("schreibt dieselbe Datei nicht zweimal", () => {
    const neu = addMediaEntry(INDEX, "1Mo 49:14", "Resources/Files/Gebiet Issachar.png");
    expect(neu).toBe(INDEX);
  });

  it("legt Frontmatter an, wenn keines da ist", () => {
    const neu = addMediaEntry("# Nur Text\n", "1Mo 1:1", "a.png", "Titel");
    expect(neu.startsWith("---\n")).toBe(true);
    expect(parseMediaIndex(neu).get("1Mo 1:1")).toEqual([{ file: "a.png", title: "Titel" }]);
    expect(neu).toContain("# Nur Text");
  });

  it("ergänzt media_attachments in vorhandenem Frontmatter", () => {
    const neu = addMediaEntry("---\ntags: [studium]\n---\n\nText.\n", "1Mo 1:1", "a.png");
    expect(neu).toContain("tags: [studium]");
    expect(parseMediaIndex(neu).get("1Mo 1:1")).toEqual([{ file: "a.png" }]);
    expect(neu).toContain("Text.");
  });

  it("kommt mit einer leeren Indexdatei zurecht", () => {
    const neu = addMediaEntry(emptyMediaIndex(), "1Mo 49:14", "a.png", "Titel");
    expect(parseMediaIndex(neu).get("1Mo 49:14")).toEqual([{ file: "a.png", title: "Titel" }]);
  });

  it("überlebt viele Einfügungen hintereinander", () => {
    let aktuell = emptyMediaIndex();
    for (let i = 1; i <= 10; i++) {
      aktuell = addMediaEntry(aktuell, `1Mo 1:${i}`, `bild-${i}.png`, `Bild ${i}`);
    }
    const index = parseMediaIndex(aktuell);
    expect(index.size).toBe(10);
    for (let i = 1; i <= 10; i++) {
      expect(index.get(`1Mo 1:${i}`), `1Mo 1:${i}`).toEqual([
        { file: `bild-${i}.png`, title: `Bild ${i}` },
      ]);
    }
  });

  it("überlebt viele Einträge unter demselben Schlüssel", () => {
    let aktuell = emptyMediaIndex();
    for (let i = 1; i <= 8; i++) {
      aktuell = addMediaEntry(aktuell, "1Mo 49:14", `bild-${i}.png`);
    }
    expect(parseMediaIndex(aktuell).get("1Mo 49:14")).toHaveLength(8);
  });

  it("schützt Doppelpunkte und Anführungszeichen in Pfad und Titel", () => {
    const neu = addMediaEntry(emptyMediaIndex(), "1Mo 1:1", "a b: c.png", 'Titel mit "Zitat"');
    const eintrag = parseMediaIndex(neu).get("1Mo 1:1")?.[0];
    expect(eintrag?.file).toBe("a b: c.png");
    expect(eintrag?.title).toBe('Titel mit "Zitat"');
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
  // Eine von Hand gepflegte Datei mit allem, was schiefgehen könnte:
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
    const neu = addMediaEntry(HANDGEMACHT, "Psalm 23:1", "neu.png");
    expect(neu).toContain("tags: [studium, medien]");
    expect(neu).toContain("- Medienindex");
    expect(neu).toContain("erstellt: 2026-01-15");
  });

  it("behält Kommentare im Block", () => {
    const neu = addMediaEntry(HANDGEMACHT, "Psalm 23:1", "neu.png");
    expect(neu).toContain("# Von Hand ergänzt, bitte behalten");
  });

  it("behält den Text unter dem Frontmatter", () => {
    const neu = addMediaEntry(HANDGEMACHT, "Psalm 23:1", "neu.png");
    expect(neu).toContain("Eine Erklärung, die stehen bleiben muss.");
    expect(neu).toContain("- eine Liste");
  });

  it("behält alle bisherigen Einträge", () => {
    const vorher = parseMediaIndex(HANDGEMACHT);
    const neu = addMediaEntry(HANDGEMACHT, "Psalm 23:1", "neu.png");
    const nachher = parseMediaIndex(neu);
    for (const [schluessel, eintraege] of vorher) {
      expect(nachher.get(schluessel), schluessel).toEqual(eintraege);
    }
  });

  it("verliert auch nach fünfzig Einfügungen nichts", () => {
    let aktuell = HANDGEMACHT;
    const vorher = parseMediaIndex(HANDGEMACHT);

    for (let i = 0; i < 50; i++) {
      // Mal ein neuer Schlüssel, mal ein bestehender.
      const schluessel = i % 3 === 0 ? "1Mo 49:14" : `1Mo 1:${i}`;
      aktuell = addMediaEntry(aktuell, schluessel, `datei-${i}.png`, `Titel ${i}`);
    }

    // Die Ausgangseinträge stehen unverändert drin …
    const nachher = parseMediaIndex(aktuell);
    for (const [schluessel, eintraege] of vorher) {
      for (const eintrag of eintraege) {
        expect(
          nachher.get(schluessel)?.some((e) => e.file === eintrag.file),
          `${schluessel} → ${eintrag.file}`,
        ).toBe(true);
      }
    }

    // … und jede eingefügte Datei ist genau einmal auffindbar.
    const alleDateien = [...nachher.values()].flat().map((e) => e.file);
    for (let i = 0; i < 50; i++) {
      expect(alleDateien.filter((d) => d === `datei-${i}.png`), `datei-${i}`).toHaveLength(1);
    }

    // Und der Rest der Datei ist immer noch da.
    expect(aktuell).toContain("tags: [studium, medien]");
    expect(aktuell).toContain("# Von Hand ergänzt, bitte behalten");
    expect(aktuell).toContain("Eine Erklärung, die stehen bleiben muss.");
  });

  it("bleibt nach dem Einfügen wieder lesbar", () => {
    let aktuell = HANDGEMACHT;
    for (let i = 0; i < 10; i++) {
      aktuell = addMediaEntry(aktuell, `1Mo 2:${i}`, `x-${i}.png`);
      // Nach jedem Schritt muss die Datei erneut parsebar sein.
      expect(parseMediaIndex(aktuell).size, `Schritt ${i}`).toBeGreaterThan(0);
    }
    expect(parseMediaIndex(aktuell).size).toBe(12);
  });
});

/**
 * Unabhängiges Orakel.
 *
 * Alle Prüfungen darüber lesen das Ergebnis mit `parseMediaIndex` zurück —
 * also mit demselben Modul, das es geschrieben hat. Teilen Schreiber und
 * Leser eine Fehlvorstellung von YAML, bleiben sie grün und die Datei ist
 * trotzdem kaputt. Genau das ist passiert: `media_attachments: {}` und eine
 * von Hand abweichend eingerückte Liste erzeugten ungültiges YAML, und die
 * gesamte Frontmatter der Indexdatei wurde damit unlesbar.
 *
 * Deshalb hier ein zweiter Leser, der nichts von diesem Modul weiss.
 */
function alsYaml(markdown: string): unknown {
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

  it.each(faelle)("bleibt gültiges YAML: %s", (_name, vorher) => {
    const nachher = addMediaEntry(vorher, "1Mo 49:14", "neu.png", "Neu");
    expect(() => alsYaml(nachher)).not.toThrow();
  });

  it.each(faelle)("und der Eintrag steht wirklich drin: %s", (_name, vorher) => {
    const nachher = addMediaEntry(vorher, "1Mo 49:14", "neu.png", "Neu");
    const gelesen = alsYaml(nachher) as Record<string, unknown>;
    const block = gelesen.media_attachments as Record<string, unknown>;
    expect(block["1Mo 49:14"]).toContainEqual({ file: "neu.png", title: "Neu" });
  });

  it("verliert keine anderen Frontmatter-Felder", () => {
    const vorher = "---\nmedia_attachments: {}\ntags:\n  - bibel\nalias: Medien\n---\n\nText";
    const gelesen = alsYaml(addMediaEntry(vorher, "1Mo 49:14", "neu.png")) as Record<string, unknown>;
    expect(gelesen.tags).toEqual(["bibel"]);
    expect(gelesen.alias).toBe("Medien");
  });

  it("bleibt auch nach zwanzig Einfügungen gültiges YAML", () => {
    let datei = "---\nmedia_attachments:\n---\n";
    for (let n = 0; n < 20; n++) {
      datei = addMediaEntry(datei, `1Mo 49:${(n % 5) + 1}`, `bild-${n}.png`, `Bild ${n}`);
    }
    const block = (alsYaml(datei) as Record<string, unknown>).media_attachments as Record<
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
    const vorher = '---\nmedia_attachments: { "1Mo 1:1": [] }\n---\n';
    expect(addMediaEntry(vorher, "1Mo 49:14", "neu.png")).toBe(vorher);
  });
});
