import { describe, it, expect } from "vitest";
import {
  parseNoteFileName,
  noteFileName,
  notePrefix,
  shortenTitle,
  uniqueNoteFileName,
  noteTemplate,
} from "../../src/core/noteNaming";
import { parseReference } from "../../src/core/referenceParser";

const ref = (s: string) => parseReference(s)!;
const V14 = ref("1. Mose 49:14");
const VERSE =
  "Ịssachar ist ein Esel mit starken Knochen, der sich zwischen den beiden Satteltaschen hinlegt.";

describe("notePrefix", () => {
  it("nutzt Kurzname und Bindestrich statt Doppelpunkt", () => {
    expect(notePrefix(V14)).toBe("1Mo 49-14");
    expect(notePrefix(ref("Matthäus 24:14"))).toBe("Mt 24-14");
  });

  it("enthält keine für Dateinamen verbotenen Zeichen", () => {
    for (const reference of ["1. Mose 49:14", "Mt 24:14", "Off 21:3-4", "Psalm 23:1"]) {
      expect(notePrefix(ref(reference))).not.toMatch(/[[\]#^|/\\:*?"<>]/);
    }
  });
});

describe("shortenTitle", () => {
  it("lässt kurze Titel unangetastet", () => {
    expect(shortenTitle("ein Esel mit starken Knochen")).toBe("ein Esel mit starken Knochen");
  });

  it("kürzt an der Wortgrenze", () => {
    const truncated = shortenTitle(VERSE, 40);
    expect(truncated.length).toBeLessThanOrEqual(41);
    expect(truncated.endsWith("…")).toBe(true);
    // Kein abgehacktes Wort vor den Auslassungspunkten.
    expect(truncated).not.toMatch(/\s\S{1,2}…$/);
  });

  it("schneidet ein einzelnes überlanges Wort hart", () => {
    // Sonst bliebe der Titel leer und der Dateiname nur das Präfix.
    const truncated = shortenTitle("A".repeat(200), 60);
    expect(truncated).toBe(`${"A".repeat(60)}…`);
  });

  it("entfernt verbotene Zeichen", () => {
    expect(shortenTitle('a[b]c#d|e/f\\g:h*i?j"k<l>m')).toBe("a b c d e f g h i j k l m");
  });

  it("normalisiert Leerraum", () => {
    expect(shortenTitle("  viel   Luft \n dazwischen  ")).toBe("viel Luft dazwischen");
  });

  it("verträgt einen leeren Titel", () => {
    expect(shortenTitle("")).toBe("");
    expect(shortenTitle("   ")).toBe("");
  });
});

describe("noteFileName", () => {
  it("baut Präfix und Titel zusammen", () => {
    expect(noteFileName(V14, "ein Esel mit starken Knochen")).toBe(
      "1Mo 49-14 ein Esel mit starken Knochen.md",
    );
  });

  it("kürzt nur den Titel, nie das Präfix", () => {
    const name = noteFileName(V14, VERSE, 30);
    expect(name.startsWith("1Mo 49-14 ")).toBe(true);
    expect(name.endsWith(".md")).toBe(true);
  });

  it("kommt ohne Titel aus", () => {
    expect(noteFileName(V14, "")).toBe("1Mo 49-14.md");
    expect(noteFileName(V14, "###")).toBe("1Mo 49-14.md");
  });

  it("erzeugt nie einen unzulässigen Dateinamen", () => {
    const name = noteFileName(V14, 'Text mit [[Link]] und #Tag und "Anführung"');
    expect(name.slice(0, -3)).not.toMatch(/[[\]#^|/\\:*?"<>]/);
  });

  it("berücksichtigt die eingestellte Höchstlänge", () => {
    expect(noteFileName(V14, VERSE, 20).length).toBeLessThan(noteFileName(V14, VERSE, 80).length);
  });
});

describe("uniqueNoteFileName", () => {
  it("gibt den Grundnamen zurück, wenn er frei ist", () => {
    expect(uniqueNoteFileName(V14, "Gedanke", () => false)).toBe("1Mo 49-14 Gedanke.md");
  });

  it("hängt bei Kollision eine Nummer an", () => {
    const belegt = new Set(["1Mo 49-14 Gedanke.md"]);
    expect(uniqueNoteFileName(V14, "Gedanke", (n) => belegt.has(n))).toBe(
      "1Mo 49-14 Gedanke (2).md",
    );
  });

  it("zählt weiter, solange belegt ist", () => {
    const belegt = new Set([
      "1Mo 49-14 Gedanke.md",
      "1Mo 49-14 Gedanke (2).md",
      "1Mo 49-14 Gedanke (3).md",
    ]);
    expect(uniqueNoteFileName(V14, "Gedanke", (n) => belegt.has(n))).toBe(
      "1Mo 49-14 Gedanke (4).md",
    );
  });
});

describe("noteTemplate", () => {
  const vorlage = noteTemplate(V14, VERSE, "NWÜ");

  it("beginnt mit Frontmatter", () => {
    expect(vorlage.startsWith("---\n")).toBe(true);
  });

  it("verlinkt den Vers so, wie der Vault es tut", () => {
    expect(vorlage).toContain('verse: "[[1. Mose 49#14|1Mo 49:14]]"');
  });

  it("beginnt leer nach dem Frontmatter", () => {
    expect(vorlage).not.toContain("> [!quote]");
    expect(vorlage).not.toContain(`> ${VERSE}`);
  });

  it("lässt highlight weg, wenn die Notiz nicht aus einer Markierung entstand", () => {
    expect(vorlage).not.toContain("highlight:");
  });

  it("nimmt den markierten Ausschnitt auf, wenn es einen gibt", () => {
    const withHighlight = noteTemplate(V14, VERSE, "NWÜ", "ein Esel mit starken Knochen");
    expect(withHighlight).toContain('highlight: "ein Esel mit starken Knochen"');
  });

  it("schützt Anführungszeichen im Ausschnitt", () => {
    expect(noteTemplate(V14, VERSE, "NWÜ", 'sagte „so" und')).toContain('\\"');
  });

  it("endet zum Schreiben bereit", () => {
    expect(vorlage.endsWith("\n")).toBe(true);
  });
});

describe("parseNoteFileName", () => {
  it("liest die Stelle aus einem selbst erzeugten Namen", () => {
    const reference = parseNoteFileName("1Mo 49-14 ein Esel mit starken Knochen.md");
    expect(reference?.book.number).toBe(1);
    expect(reference?.chapter).toBe(49);
    expect(reference?.startVerse).toBe(14);
  });

  it("kommt ohne Dateiendung aus", () => {
    expect(parseNoteFileName("Mt 24-14 Predigtwerk")?.book.number).toBe(40);
  });

  it("liest den Namen einer Notiz aus dem Vorgänger-Plugin", () => {
    // "1Ch 7-4 Notiz.md" liegt without Frontmatter im Studienordner.
    const reference = parseNoteFileName("1Ch 7-4 Notiz.md");
    expect(reference?.book.number).toBe(13);
    expect(reference?.chapter).toBe(7);
    expect(reference?.startVerse).toBe(4);
  });

  it("kommt ohne Titel aus", () => {
    expect(parseNoteFileName("1Mo 49-14.md")?.startVerse).toBe(14);
  });

  it("verträgt volle Buchnamen", () => {
    expect(parseNoteFileName("1. Mose 49-14 Gedanke.md")?.book.number).toBe(1);
  });

  it("ist die Umkehrung von noteFileName", () => {
    for (const input of ["1. Mose 49:14", "Matthäus 24:14", "Psalm 23:1", "Obadja 1:1"]) {
      const reference = ref(input);
      const name = noteFileName(reference, "irgendein Titel");
      const back = parseNoteFileName(name);
      expect(back?.book.number, input).toBe(reference.book.number);
      expect(back?.chapter, input).toBe(reference.chapter);
      expect(back?.startVerse, input).toBe(reference.startVerse);
    }
  });

  it("lehnt gewöhnliche Notiztitel ab", () => {
    expect(parseNoteFileName("Issachar war bereit Verantwortung zu übernehmen.md")).toBeNull();
    expect(parseNoteFileName("Gedanken 2024-05 zum Studium.md")).toBeNull();
    expect(parseNoteFileName("Notiz.md")).toBeNull();
  });
});
