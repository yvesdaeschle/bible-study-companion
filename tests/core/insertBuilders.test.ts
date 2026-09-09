import { describe, it, expect } from "vitest";
import { buildLink, buildEmbed, buildQuote, anchorFor } from "../../src/core/insertBuilders";
import { parseReference } from "../../src/core/referenceParser";
import { parseEmbedTarget } from "../../src/core/embedParser";

const ref = (s: string) => parseReference(s)!;

describe("anchorFor", () => {
  it("ankert auf dem Anfangsvers", () => {
    expect(anchorFor(ref("1. Mose 49:14-15"))).toBe("1. Mose 49#14");
  });

  it("nutzt den vollen Buchnamen, wie die Dateien heissen", () => {
    expect(anchorFor(ref("1Mo 49:14"))).toBe("1. Mose 49#14");
    expect(anchorFor(ref("mt 24:14"))).toBe("Matthäus 24#14");
  });
});

describe("buildLink", () => {
  it("baut einen Link auf einen Einzelvers", () => {
    expect(buildLink(ref("1. Mose 49:14"))).toBe("[[1. Mose 49#14|1Mo 49:14]]");
  });

  it("ankert bei einem Bereich auf dem Anfangsvers, zeigt aber den Bereich", () => {
    // Eine Ueberschrift "14-15" gibt es in der Kapiteldatei nicht; Obsidians
    // Navigation muss auf 14 zeigen.
    expect(buildLink(ref("1. Mose 49:14-15"))).toBe("[[1. Mose 49#14|1Mo 49:14, 15]]");
    expect(buildLink(ref("1. Mose 1:1-3"))).toBe("[[1. Mose 1#1|1Mo 1:1-3]]");
  });

  it("lässt bei einem ganzen Kapitel den Anker weg", () => {
    expect(buildLink(ref("Psalm 23"))).toBe("[[Psalm 23|Ps 23]]");
  });

  it("nutzt die Schreibweise, die auch im Vault steht", () => {
    // Der Vault zitiert durchgehend als [[1. Mose 49#14]].
    expect(buildLink(ref("gen 49:14"))).toContain("[[1. Mose 49#14");
  });
});

describe("buildEmbed", () => {
  it("schreibt einen Einzelvers ohne Bereich", () => {
    expect(buildEmbed(ref("Matthäus 24:14"))).toBe("![[Matthäus 24#14]]");
  });

  it("schreibt einen Bereich aus", () => {
    expect(buildEmbed(ref("1. Mose 49:14-15"))).toBe("![[1. Mose 49#14-15]]");
    expect(buildEmbed(ref("1. Mose 1:1-3"))).toBe("![[1. Mose 1#1-3]]");
  });

  it("erzeugt etwas, das der eigene Nachbearbeiter wieder liest", () => {
    for (const eingabe of ["1. Mose 49:14", "1. Mose 49:14-15", "Mt 24:14", "Off 21:3-4"]) {
      const stelle = ref(eingabe);
      const einbettung = buildEmbed(stelle);
      const ziel = einbettung.slice(3, -2); // ![[ … ]]
      const zurueck = parseEmbedTarget(ziel);
      expect(zurueck?.book.number, eingabe).toBe(stelle.book.number);
      expect(zurueck?.chapter, eingabe).toBe(stelle.chapter);
      expect(zurueck?.startVerse, eingabe).toBe(stelle.startVerse);
      expect(zurueck?.endVerse, eingabe).toBe(stelle.endVerse);
    }
  });

  it("bleibt bei einem ganzen Kapitel bei Obsidians eigener Einbettung", () => {
    const einbettung = buildEmbed(ref("Psalm 23"));
    expect(einbettung).toBe("![[Psalm 23]]");
    // Und der Nachbearbeiter lässt sie in Ruhe.
    expect(parseEmbedTarget("Psalm 23")).toBeNull();
  });
});

describe("buildQuote", () => {
  const V14 = "Ịssachar ist ein Esel mit starken Knochen.";
  const V15 = "Er wird sehen, dass der Ruheort gut ist.";

  it("baut einen Zitatblock mit Quellenangabe", () => {
    expect(buildQuote(ref("1. Mose 49:14"), [{ number: 14, text: V14 }], "NWÜ")).toBe(
      `> [!quote] 1. Mose 49:14 (NWÜ)\n> ${V14}`,
    );
  });

  it("lässt bei einem Einzelvers die Versnummer weg", () => {
    // Die Quellenangabe darüber nennt sie bereits.
    const zitat = buildQuote(ref("1. Mose 49:14"), [{ number: 14, text: V14 }], "NWÜ");
    expect(zitat).not.toContain("**14**");
  });

  it("stellt bei mehreren Versen die Nummern voran", () => {
    const zitat = buildQuote(
      ref("1. Mose 49:14-15"),
      [
        { number: 14, text: V14 },
        { number: 15, text: V15 },
      ],
      "NWÜ",
    );
    expect(zitat).toBe(
      `> [!quote] 1. Mose 49:14, 15 (NWÜ)\n> **14** ${V14}\n> **15** ${V15}`,
    );
  });

  it("setzt jede Zeile in den Zitatblock", () => {
    const zitat = buildQuote(ref("1. Mose 49:14"), [{ number: 14, text: "Eins\nZwei" }], "NWÜ");
    for (const zeile of zitat.split("\n")) expect(zeile.startsWith(">")).toBe(true);
  });

  it("nennt die eingestellte Übersetzung", () => {
    expect(buildQuote(ref("Mt 24:14"), [{ number: 14, text: "x" }], "NWT")).toContain("(NWT)");
  });

  it("verträgt einen leeren Verstext", () => {
    const zitat = buildQuote(ref("1. Mose 49:14"), [], "NWÜ");
    expect(zitat.split("\n")[0]).toContain("1. Mose 49:14");
    expect(zitat.split("\n").every((z) => z.startsWith(">"))).toBe(true);
  });
});
