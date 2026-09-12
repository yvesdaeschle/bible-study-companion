import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

/**
 * Wächter über das Leitprinzip aus PLAN.md:
 *
 *   src/core/ enthält reine Logik und importiert Obsidian nicht.
 *
 * Grund: Obsidians API lässt sich in Vitest nicht laden, without den halben
 * Editor zu mocken. Sobald Fachlogik direkt gegen `obsidian` schreibt, ist
 * sie nicht mehr automatisiert prüfbar — und genau das soll hier auffallen,
 * bevor es sich ausbreitet.
 *
 * Erlaubt bleibt `import type`: TypeScript entfernt solche Importe beim
 * Übersetzen restlos, sie erzeugen also keine Laufzeitabhängigkeit und
 * brechen keinen Test.
 */

const CORE_DIRS = ["src/core", "src/data"];

/** Findet Obsidian-Importe, die zur Laufzeit bestehen bleiben. */
export function findRuntimeImports(source: string): string[] {
  const match: string[] = [];
  const lines = source.split("\n");

  lines.forEach((line, i) => {
    const withoutComment = line.replace(/\/\/.*$/, "");
    const nenntObsidian =
      /\bfrom\s*["']obsidian["']/.test(withoutComment) ||
      /\brequire\s*\(\s*["']obsidian["']\s*\)/.test(withoutComment) ||
      /\bimport\s*\(\s*["']obsidian["']\s*\)/.test(withoutComment) ||
      /^\s*import\s+["']obsidian["']/.test(withoutComment);

    if (!nenntObsidian) return;
    // Reine Typimporte sind unschädlich, sie verschwinden beim Übersetzen.
    if (/^\s*import\s+type\b/.test(withoutComment)) return;

    match.push(`Zeile ${i + 1}: ${line.trim()}`);
  });

  return match;
}

/** Sammelt all .ts-Dateien unterhalb eines Verzeichnisses. */
function collectFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const ergebnis: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) ergebnis.push(...collectFiles(path));
    else if (entry.name.endsWith(".ts")) ergebnis.push(path);
  }
  return ergebnis;
}

describe("Erkennung von Obsidian-Importen", () => {
  it("erkennt den gewöhnlichen Wertimport", () => {
    expect(findRuntimeImports(`import { Plugin } from "obsidian";`)).toHaveLength(1);
    expect(findRuntimeImports(`import { Plugin } from 'obsidian';`)).toHaveLength(1);
  });

  it("erkennt require und dynamischen Import", () => {
    expect(findRuntimeImports(`const o = require("obsidian");`)).toHaveLength(1);
    expect(findRuntimeImports(`const o = await import("obsidian");`)).toHaveLength(1);
  });

  it("erkennt den Import ohne Bindung", () => {
    expect(findRuntimeImports(`import "obsidian";`)).toHaveLength(1);
  });

  it("lässt reine Typimporte durch", () => {
    expect(findRuntimeImports(`import type { TFile } from "obsidian";`)).toHaveLength(0);
  });

  it("schlägt bei auskommentiertem Code nicht an", () => {
    expect(findRuntimeImports(`// import { Plugin } from "obsidian";`)).toHaveLength(0);
  });

  it("verwechselt ähnliche Paketnamen nicht", () => {
    expect(findRuntimeImports(`import x from "obsidian-dataview";`)).toHaveLength(0);
    expect(findRuntimeImports(`import y from "./obsidian";`)).toHaveLength(0);
  });

  it("meldet die Zeilennummer mit", () => {
    const [match] = findRuntimeImports(`const a = 1;\nimport { App } from "obsidian";`);
    expect(match).toContain("Zeile 2");
  });
});

describe("src/core bleibt frei von Obsidian", () => {
  it("importiert Obsidian in keiner Kerndatei", () => {
    const violations = CORE_DIRS.flatMap(collectFiles)
      .map((file) => ({ file, match: findRuntimeImports(readFileSync(file, "utf8")) }))
      .filter(({ match }) => match.length > 0)
      .map(({ file, match }) => `${file}\n    ${match.join("\n    ")}`);

    expect(
      violations,
      `Fachlogik in ${CORE_DIRS.join(", ")} darf Obsidian nicht importieren — sonst ist sie ` +
        `nicht mehr testbar. Adapter gehören nach src/views/ oder src/indexers/.\n\n` +
        violations.join("\n\n"),
    ).toEqual([]);
  });
});
