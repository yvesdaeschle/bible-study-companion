import { describe, it, expect } from "vitest";
import {
  jwLibraryUrl,
  wolUrl,
  bibleCode,
  LANGUAGES,
  translationLabel,
  aktiveSprachen,
  DEFAULT_LANGUAGE,
} from "../../src/core/languageService";
import { parseReference } from "../../src/core/referenceParser";
import type { ScriptureRef } from "../../src/core/types";

const ref = (input: string): ScriptureRef => {
  const readBack = parseReference(input);
  if (!readBack) throw new Error(`Testaufbau falsch: "${input}" nicht lesbar`);
  return readBack;
};

describe("bibleCode", () => {
  it("polstert auf zwei, drei und drei Stellen", () => {
    expect(bibleCode(1, 1, 10)).toBe("01001010");
    expect(bibleCode(1, 49, 14)).toBe("01049014");
    expect(bibleCode(40, 24, 14)).toBe("40024014");
    expect(bibleCode(66, 22, 21)).toBe("66022021");
  });

  it("bleibt bei dreistelligen Kapiteln achtstellig", () => {
    expect(bibleCode(19, 150, 6)).toBe("19150006");
    expect(bibleCode(19, 119, 176)).toHaveLength(8);
  });

  it("ist für jede Stelle achtstellig", () => {
    expect(bibleCode(1, 1, 1)).toHaveLength(8);
    expect(bibleCode(66, 22, 21)).toHaveLength(8);
  });
});

describe("jwLibraryUrl", () => {
  it("baut den Link für einen Einzelvers", () => {
    expect(jwLibraryUrl(ref("1. Mose 1:10"))).toBe(
      "jwlibrary:///finder?bible=01001010&wtlocale=X",
    );
  });

  it("baut den Link für einen Versbereich", () => {
    expect(jwLibraryUrl(ref("1. Mose 49:14-15"))).toBe(
      "jwlibrary:///finder?bible=01049014-01049015&wtlocale=X",
    );
  });

  it("macht aus einem Einzelvers keinen Bereich", () => {
    expect(jwLibraryUrl(ref("Matthäus 24:14"))).toBe(
      "jwlibrary:///finder?bible=40024014&wtlocale=X",
    );
  });

  it("nimmt bei ganzen Kapiteln Vers 1", () => {
    expect(jwLibraryUrl(ref("Psalm 23"))).toBe("jwlibrary:///finder?bible=19023001&wtlocale=X");
  });

  it("wechselt mit der Sprache nur das Symbol", () => {
    const reference = ref("1. Mose 1:10");
    expect(jwLibraryUrl(reference, "en")).toBe("jwlibrary:///finder?bible=01001010&wtlocale=E");
    expect(jwLibraryUrl(reference, "es")).toBe("jwlibrary:///finder?bible=01001010&wtlocale=S");
    expect(jwLibraryUrl(reference, "fr")).toBe("jwlibrary:///finder?bible=01001010&wtlocale=F");
  });

  it("benutzt Deutsch, wenn nichts angegeben ist", () => {
    expect(jwLibraryUrl(ref("1. Mose 1:1"))).toContain("wtlocale=X");
  });
});

describe("wolUrl", () => {
  it("baut den deutschen Link mit geöffnetem Studienbereich", () => {
    expect(wolUrl(ref("1. Mose 1:10"))).toBe(
      "https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/1/1#study=discover&v=1:1:10",
    );
  });

  it("benutzt Buchnummer und Kapitel ungepolstert", () => {
    expect(wolUrl(ref("Matthäus 24:14"))).toBe(
      "https://wol.jw.org/de/wol/b/r10/lp-x/nwtsty/40/24#study=discover&v=40:24:14",
    );
  });

  it("zeigt bei einem Bereich auf den Startvers", () => {
    expect(wolUrl(ref("1. Mose 49:14-15"))).toContain("&v=1:49:14");
  });

  it("wechselt mit der Sprache Basispfad und Kennung", () => {
    const reference = ref("1. Mose 1:10");
    expect(wolUrl(reference, "en")).toContain("/en/wol/b/r1/lp-e/");
    expect(wolUrl(reference, "es")).toContain("/es/wol/b/r4/lp-s/");
    expect(wolUrl(reference, "fr")).toContain("/fr/wol/b/r30/lp-f/");
  });

  it("ist eine gültige URL", () => {
    expect(() => new URL(wolUrl(ref("1. Mose 1:1")))).not.toThrow();
  });
});

describe("Sprachtabelle", () => {
  it("führt jede Sprache vollständig", () => {
    for (const [code, config] of Object.entries(LANGUAGES)) {
      expect(config.wtSymbol, code).toMatch(/^[A-Z]$/);
      expect(config.wolBase, code).toMatch(/^\/[a-z]{2}\/wol\/b\/r\d+\/lp-[a-z]\/$/);
      expect(config.bibleIcon, code).toBeTruthy();
      expect(config.label, code).toBeTruthy();
      expect(config.translation, code).toBeTruthy();
    }
  });

  it("vergibt jedes Wachtturm-Symbol nur einmal", () => {
    const symbole = Object.values(LANGUAGES).map((c) => c.wtSymbol);
    expect(new Set(symbole).size).toBe(symbole.length);
  });

  it("nennt Deutsch NWÜ", () => {
    expect(translationLabel("de")).toBe("NWÜ");
    expect(translationLabel()).toBe("NWÜ");
    expect(translationLabel("en")).toBe("NWT");
  });
});

/*
 * Angeboten wird, was auch geliefert werden kann.
 *
 * Der Einstellungs-Tab zählte die ganze Matrix auf. Wer Englisch wählte, bekam
 * englische Links und das Kürzel „NWT" über einem Verstext, der weiterhin
 * deutsch aus den Kapiteldateien kam — die Übersetzung kann das Plugin nicht
 * liefern. README und PLAN sagen „active ist eine"; die Oberfläche sagte etwas
 * anderes.
 */
describe("aktiveSprachen", () => {
  it("nennt genau die Sprachen, für die es Bibeltext gibt", () => {
    expect(aktiveSprachen()).toEqual(["de"]);
  });

  it("die Vorgabesprache ist immer darunter", () => {
    expect(aktiveSprachen()).toContain(DEFAULT_LANGUAGE);
  });

  it("die Matrix bleibt vollständig — offen für später, nur nicht angeboten", () => {
    expect(Object.keys(LANGUAGES).sort()).toEqual(["de", "en", "es", "fr"]);
    for (const config of Object.values(LANGUAGES)) {
      expect(config.wtSymbol, config.label).toBeTruthy();
      expect(config.wolBase, config.label).toMatch(/^\/\w+\/wol\//);
    }
  });
});
