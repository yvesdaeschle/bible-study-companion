import { describe, it, expect } from "vitest";
import {
  parseNoteFileName,
  noteFileName,
  notePrefix,
  shortenTitle,
  uniqueNoteFileName,
  noteTemplate,
} from "./noteNaming";
import { parseReference } from "./referenceParser";

const ref = (s: string) => parseReference(s)!;
const V14 = ref("1. Mose 49:14");
const VERS =
  "Ịssachar ist ein Esel mit starken Knochen, der sich zwischen den beiden Satteltaschen hinlegt.";

describe("notePrefix", () => {
  it("nutzt Kurzname und Bindestrich statt Doppelpunkt", () => {
    expect(notePrefix(V14)).toBe("1Mo 49-14");
    expect(notePrefix(ref("Matthäus 24:14"))).toBe("Mt 24-14");
  });

  it("enthält keine für Dateinamen verbotenen Zeichen", () => {
    for (const stelle of ["1. Mose 49:14", "Mt 24:14", "Off 21:3-4", "Psalm 23:1"]) {
      expect(notePrefix(ref(stelle))).not.toMatch(/[[\]#^|/\\:*?"<>]/);
    }
  });
});

describe("shortenTitle", () => {
  it("lässt kurze Titel unangetastet", () => {
    expect(shortenTitle("ein Esel mit starken Knochen")).toBe("ein Esel mit starken Knochen");
  });

  it("kürzt an der Wortgrenze", () => {
    const gekuerzt = shortenTitle(VERS, 40);
    expect(gekuerzt.length).toBeLessThanOrEqual(41);
    expect(gekuerzt.endsWith("…")).toBe(true);
    // Kein abgehacktes Wort vor den Auslassungspunkten.
    expect(gekuerzt).not.toMatch(/\s\S{1,2}…$/);
  });

  it("schneidet ein einzelnes überlanges Wort hart", () => {
    // Sonst bliebe der Titel leer und der Dateiname nur das Präfix.
    const gekuerzt = shortenTitle("A".repeat(200), 60);
    expect(gekuerzt).toBe(`${"A".repeat(60)}…`);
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
    const name = noteFileName(V14, VERS, 30);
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
    expect(noteFileName(V14, VERS, 20).length).toBeLessThan(noteFileName(V14, VERS, 80).length);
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
  const vorlage = noteTemplate(V14, VERS, "NWÜ");

  it("beginnt mit Frontmatter", () => {
    expect(vorlage.startsWith("---\n")).toBe(true);
  });

  it("verlinkt den Vers so, wie der Vault es tut", () => {
    expect(vorlage).toContain('verse: "[[1. Mose 49#14|1Mo 49:14]]"');
  });

  it("führt den Verstext als Zitat mit Quellenangabe", () => {
    expect(vorlage).toContain("> [!quote] 1. Mose 49:14 (NWÜ)");
    expect(vorlage).toContain(`> ${VERS}`);
  });

  it("lässt highlight weg, wenn die Notiz nicht aus einer Markierung entstand", () => {
    expect(vorlage).not.toContain("highlight:");
  });

  it("nimmt den markierten Ausschnitt auf, wenn es einen gibt", () => {
    const mitMarkierung = noteTemplate(V14, VERS, "NWÜ", "ein Esel mit starken Knochen");
    expect(mitMarkierung).toContain('highlight: "ein Esel mit starken Knochen"');
  });

  it("schützt Anführungszeichen im Ausschnitt", () => {
    expect(noteTemplate(V14, VERS, "NWÜ", 'sagte „so" und')).toContain('\\"');
  });

  it("endet mit Platz zum Schreiben", () => {
    expect(vorlage.endsWith("\n\n")).toBe(true);
  });
});

describe("parseNoteFileName", () => {
  it("liest die Stelle aus einem selbst erzeugten Namen", () => {
    const stelle = parseNoteFileName("1Mo 49-14 ein Esel mit starken Knochen.md");
    expect(stelle?.book.number).toBe(1);
    expect(stelle?.chapter).toBe(49);
    expect(stelle?.startVerse).toBe(14);
  });

  it("kommt ohne Dateiendung aus", () => {
    expect(parseNoteFileName("Mt 24-14 Predigtwerk")?.book.number).toBe(40);
  });

  it("liest den Namen einer Notiz aus dem Vorgänger-Plugin", () => {
    // "1Ch 7-4 Notiz.md" liegt ohne Frontmatter im Studienordner.
    const stelle = parseNoteFileName("1Ch 7-4 Notiz.md");
    expect(stelle?.book.number).toBe(13);
    expect(stelle?.chapter).toBe(7);
    expect(stelle?.startVerse).toBe(4);
  });

  it("kommt ohne Titel aus", () => {
    expect(parseNoteFileName("1Mo 49-14.md")?.startVerse).toBe(14);
  });

  it("verträgt volle Buchnamen", () => {
    expect(parseNoteFileName("1. Mose 49-14 Gedanke.md")?.book.number).toBe(1);
  });

  it("ist die Umkehrung von noteFileName", () => {
    for (const eingabe of ["1. Mose 49:14", "Matthäus 24:14", "Psalm 23:1", "Obadja 1:1"]) {
      const stelle = ref(eingabe);
      const name = noteFileName(stelle, "irgendein Titel");
      const zurueck = parseNoteFileName(name);
      expect(zurueck?.book.number, eingabe).toBe(stelle.book.number);
      expect(zurueck?.chapter, eingabe).toBe(stelle.chapter);
      expect(zurueck?.startVerse, eingabe).toBe(stelle.startVerse);
    }
  });

  it("lehnt gewöhnliche Notiztitel ab", () => {
    expect(parseNoteFileName("Issachar war bereit Verantwortung zu übernehmen.md")).toBeNull();
    expect(parseNoteFileName("Gedanken 2024-05 zum Studium.md")).toBeNull();
    expect(parseNoteFileName("Notiz.md")).toBeNull();
  });
});
