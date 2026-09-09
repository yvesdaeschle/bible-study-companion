import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

/**
 * Wächter über das Leitprinzip aus PLAN.md:
 *
 *   src/core/ enthält reine Logik und importiert Obsidian nicht.
 *
 * Grund: Obsidians API lässt sich in Vitest nicht laden, ohne den halben
 * Editor zu mocken. Sobald Fachlogik direkt gegen `obsidian` schreibt, ist
 * sie nicht mehr automatisiert prüfbar — und genau das soll hier auffallen,
 * bevor es sich ausbreitet.
 *
 * Erlaubt bleibt `import type`: TypeScript entfernt solche Importe beim
 * Übersetzen restlos, sie erzeugen also keine Laufzeitabhängigkeit und
 * brechen keinen Test.
 */

const KERN_VERZEICHNISSE = ["src/core", "src/data"];

/** Findet Obsidian-Importe, die zur Laufzeit bestehen bleiben. */
export function findeLaufzeitImporte(quelltext: string): string[] {
  const treffer: string[] = [];
  const zeilen = quelltext.split("\n");

  zeilen.forEach((zeile, i) => {
    const ohneKommentar = zeile.replace(/\/\/.*$/, "");
    const nenntObsidian =
      /\bfrom\s*["']obsidian["']/.test(ohneKommentar) ||
      /\brequire\s*\(\s*["']obsidian["']\s*\)/.test(ohneKommentar) ||
      /\bimport\s*\(\s*["']obsidian["']\s*\)/.test(ohneKommentar) ||
      /^\s*import\s+["']obsidian["']/.test(ohneKommentar);

    if (!nenntObsidian) return;
    // Reine Typimporte sind unschädlich, sie verschwinden beim Übersetzen.
    if (/^\s*import\s+type\b/.test(ohneKommentar)) return;

    treffer.push(`Zeile ${i + 1}: ${zeile.trim()}`);
  });

  return treffer;
}

/** Sammelt alle .ts-Dateien unterhalb eines Verzeichnisses. */
function sammleDateien(verzeichnis: string): string[] {
  if (!existsSync(verzeichnis)) return [];
  const ergebnis: string[] = [];
  for (const eintrag of readdirSync(verzeichnis, { withFileTypes: true })) {
    const pfad = join(verzeichnis, eintrag.name);
    if (eintrag.isDirectory()) ergebnis.push(...sammleDateien(pfad));
    else if (eintrag.name.endsWith(".ts")) ergebnis.push(pfad);
  }
  return ergebnis;
}

describe("Erkennung von Obsidian-Importen", () => {
  it("erkennt den gewöhnlichen Wertimport", () => {
    expect(findeLaufzeitImporte(`import { Plugin } from "obsidian";`)).toHaveLength(1);
    expect(findeLaufzeitImporte(`import { Plugin } from 'obsidian';`)).toHaveLength(1);
  });

  it("erkennt require und dynamischen Import", () => {
    expect(findeLaufzeitImporte(`const o = require("obsidian");`)).toHaveLength(1);
    expect(findeLaufzeitImporte(`const o = await import("obsidian");`)).toHaveLength(1);
  });

  it("erkennt den Import ohne Bindung", () => {
    expect(findeLaufzeitImporte(`import "obsidian";`)).toHaveLength(1);
  });

  it("lässt reine Typimporte durch", () => {
    expect(findeLaufzeitImporte(`import type { TFile } from "obsidian";`)).toHaveLength(0);
  });

  it("schlägt bei auskommentiertem Code nicht an", () => {
    expect(findeLaufzeitImporte(`// import { Plugin } from "obsidian";`)).toHaveLength(0);
  });

  it("verwechselt ähnliche Paketnamen nicht", () => {
    expect(findeLaufzeitImporte(`import x from "obsidian-dataview";`)).toHaveLength(0);
    expect(findeLaufzeitImporte(`import y from "./obsidian";`)).toHaveLength(0);
  });

  it("meldet die Zeilennummer mit", () => {
    const [treffer] = findeLaufzeitImporte(`const a = 1;\nimport { App } from "obsidian";`);
    expect(treffer).toContain("Zeile 2");
  });
});

describe("src/core bleibt frei von Obsidian", () => {
  it("importiert Obsidian in keiner Kerndatei", () => {
    const verstoesse = KERN_VERZEICHNISSE.flatMap(sammleDateien)
      .map((datei) => ({ datei, treffer: findeLaufzeitImporte(readFileSync(datei, "utf8")) }))
      .filter(({ treffer }) => treffer.length > 0)
      .map(({ datei, treffer }) => `${datei}\n    ${treffer.join("\n    ")}`);

    expect(
      verstoesse,
      `Fachlogik in ${KERN_VERZEICHNISSE.join(", ")} darf Obsidian nicht importieren — sonst ist sie ` +
        `nicht mehr testbar. Adapter gehören nach src/views/ oder src/indexers/.\n\n` +
        verstoesse.join("\n\n"),
    ).toEqual([]);
  });
});
