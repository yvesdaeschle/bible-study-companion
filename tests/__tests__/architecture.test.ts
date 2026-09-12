import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

/**
 * Guard over the governing principle from PLAN.md:
 *
 *   src/core/ holds pure logic and does not import Obsidian.
 *
 * The reason: Obsidian's API cannot be loaded in Vitest without mocking half
 * the editor. As soon as business logic writes directly against `obsidian` it
 * is no longer automatically checkable — and that is exactly what should be
 * noticed here, before it spreads.
 *
 * `import type` stays allowed: TypeScript removes such imports entirely when
 * compiling, so they create no runtime dependency and break no test.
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
    // Pure type imports are harmless, they disappear on compilation.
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
