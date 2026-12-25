import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, dirname, normalize } from "node:path";
import { builtinModules } from "node:module";

/**
 * Guard over the three rules that hold the layering together.
 *
 *   1. `src/core/` and `src/data/` hold pure logic and do not import Obsidian.
 *   2. They do not read from the outer layers either — dependencies point
 *      inward only.
 *   3. Nothing anywhere in `src/` imports a Node built-in.
 *
 * The reasons differ. For 1 and 2 it is testability: Obsidian's API cannot be
 * loaded in Vitest without mocking half the editor, and a core that reaches
 * into `views/` drags the whole view along into every test. For 3 it is
 * Obsidian Mobile — there is no `fs` there, and esbuild marks built-ins as
 * external, so such an import does not fail at build time but on the phone.
 *
 * `import type` stays allowed throughout: TypeScript removes such imports
 * entirely when compiling, so they create no runtime dependency.
 */

/** Directories whose content has to stay pure. */
const CORE_DIRS = ["src/core", "src/data"];

/** Where the layer rule permits core and data to import from. */
const CORE_MAY_IMPORT_FROM = CORE_DIRS;

const NODE_BUILTINS = new Set(builtinModules);

export interface FoundImport {
  /** The module specifier exactly as written. */
  module: string;
  /** `import type …` — disappears on compilation. */
  typeOnly: boolean;
  /** Line the statement begins on, 1-based. */
  line: number;
  /** The source line, for the error message. */
  text: string;
}

/**
 * Collects every import in a file.
 *
 * Line-oriented, and that is deliberate: it is what makes `//` comments
 * harmless. Import statements spanning several lines are held together by
 * `openStatement` — otherwise a multi-line `import type { … } from "…"` would
 * be read as a runtime import, because the closing line carries the `from` but
 * not the `type`.
 */
export function collectImports(source: string): FoundImport[] {
  const found: FoundImport[] = [];
  let openStatement: { line: number; typeOnly: boolean } | null = null;

  source.split("\n").forEach((raw, i) => {
    const line = raw.replace(/\/\/.*$/, "");
    const startsHere = /^\s*import\b/.test(line);
    const typeOnlyHere = /^\s*import\s+type\b/.test(line);
    if (startsHere) openStatement = { line: i + 1, typeOnly: typeOnlyHere };

    const fromClause = /\bfrom\s*["']([^"']+)["']/.exec(line);
    if (fromClause) {
      const owner = startsHere || !openStatement ? { line: i + 1, typeOnly: typeOnlyHere } : openStatement;
      found.push({ module: fromClause[1], typeOnly: owner.typeOnly, line: owner.line, text: raw.trim() });
      openStatement = null;
      return;
    }

    // `import "modul";` — no binding, purely for the side effect.
    const bare = /^\s*import\s*["']([^"']+)["']/.exec(line);
    if (bare) {
      found.push({ module: bare[1], typeOnly: false, line: i + 1, text: raw.trim() });
      openStatement = null;
      return;
    }

    // `require("modul")` and `await import("modul")` are always runtime.
    for (const match of line.matchAll(/\b(?:require|import)\s*\(\s*["']([^"']+)["']\s*\)/g)) {
      found.push({ module: match[1], typeOnly: false, line: i + 1, text: raw.trim() });
    }
  });

  return found;
}

/**
 * Imports of a module that remain in place at runtime.
 *
 * `isForbidden` decides which module is meant; by default Obsidian, which is
 * what this guard was originally written for.
 */
export function findRuntimeImports(
  source: string,
  isForbidden: (module: string) => boolean = (m) => m === "obsidian",
): string[] {
  return collectImports(source)
    .filter((entry) => !entry.typeOnly && isForbidden(entry.module))
    .map((entry) => `Zeile ${entry.line}: ${entry.text}`);
}

/** Is this a Node built-in — `node:fs` as well as the bare `fs`? */
export function isNodeBuiltin(module: string): boolean {
  return module.startsWith("node:") || NODE_BUILTINS.has(module);
}

/**
 * The directory a relative import lands in, relative to the repository.
 *
 * `null` for a package import — there is no directory to judge there.
 */
export function importTargetDir(file: string, specifier: string): string | null {
  if (!specifier.startsWith(".")) return null;
  return normalize(join(dirname(file), specifier)).replace(/\\/g, "/");
}

/** Collects every .ts file below a directory. */
function collectFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const result: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) result.push(...collectFiles(path));
    else if (entry.name.endsWith(".ts")) result.push(path);
  }
  return result;
}

describe("collecting imports", () => {
  it("detects the ordinary value import", () => {
    expect(findRuntimeImports(`import { Plugin } from "obsidian";`)).toHaveLength(1);
    expect(findRuntimeImports(`import { Plugin } from 'obsidian';`)).toHaveLength(1);
  });

  it("detects require and dynamic import", () => {
    expect(findRuntimeImports(`const o = require("obsidian");`)).toHaveLength(1);
    expect(findRuntimeImports(`const o = await import("obsidian");`)).toHaveLength(1);
  });

  it("lets pure type imports through", () => {
    expect(findRuntimeImports(`import type { TFile } from "obsidian";`)).toHaveLength(0);
  });

  it("lets a type import spanning several lines through too", () => {
    // The closing line carries the `from` but not the `type`. Judged line by
    // line on its own it would look like a runtime import.
    const source = `import type {\n  TFile,\n  TFolder,\n} from "obsidian";`;
    expect(findRuntimeImports(source)).toHaveLength(0);
  });

  it("still catches a value import spanning several lines", () => {
    const source = `import {\n  Plugin,\n  type TFile,\n} from "obsidian";`;
    expect(findRuntimeImports(source)).toHaveLength(1);
  });

  it("does not fire on commented-out code", () => {
    expect(findRuntimeImports(`// import { Plugin } from "obsidian";`)).toHaveLength(0);
  });
});

describe("src/core stays free of Obsidian", () => {
  it("imports Obsidian in no core file", () => {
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

describe("dependencies point inward only", () => {
  it("reads nothing from the outer layers in core and data", () => {
    const violations: string[] = [];

    for (const file of CORE_DIRS.flatMap(collectFiles)) {
      for (const entry of collectImports(readFileSync(file, "utf8"))) {
        if (entry.typeOnly) continue;
        const target = importTargetDir(file, entry.module);
        if (target === null) continue; // package import — rule 1 judges that
        const allowed = CORE_MAY_IMPORT_FROM.some((dir) => target.startsWith(`${dir}/`));
        if (!allowed) violations.push(`${file}:${entry.line} → ${entry.module}`);
      }
    }

    expect(
      violations,
      `${CORE_DIRS.join(" and ")} may only read from ${CORE_MAY_IMPORT_FROM.join(", ")}. ` +
        `A core that reaches into views/ or obsidian/ drags the whole view into every test ` +
        `— and the dependency then runs outward instead of inward.\n\n` +
        violations.join("\n"),
    ).toEqual([]);
  });
});

/**
 * `src/desktop/` is where the plugin may reach Node at all: through
 * `window.require` with a variable name at the moment of a call, never an
 * import (that would fail when the plugin loads on a phone), and only in a file
 * that asks `Platform.isDesktopApp` first. The rule below still catches any
 * literal `require("fs")` there too.
 */
describe("src stays free of Node built-ins", () => {
  it("imports fs, path or siblings nowhere", () => {
    const violations: string[] = [];

    for (const file of collectFiles("src")) {
      for (const entry of collectImports(readFileSync(file, "utf8"))) {
        if (entry.typeOnly) continue;
        if (isNodeBuiltin(entry.module)) violations.push(`${file}:${entry.line} → ${entry.module}`);
      }
    }

    expect(
      violations,
      `No module under src/ may import a Node built-in. There is none on Obsidian Mobile, ` +
        `and esbuild marks it as external — so the error does not appear at build time but ` +
        `on the phone.\n\n` +
        violations.join("\n"),
    ).toEqual([]);
  });

  it("keeps window.require to src/desktop/, behind Platform.isDesktopApp", () => {
    for (const file of collectFiles("src")) {
      const source = readFileSync(file, "utf8");
      if (!/\.require\b/.test(source.replace(/\/\/.*$/gm, ""))) continue;
      expect(file.replace(/\\/g, "/"), "window.require outside src/desktop/").toMatch(/^src\/desktop\//);
      expect(source, file).toContain("Platform.isDesktopApp");
    }
  });

  it("finds the files at all", () => {
    // Otherwise the check above would be silently ineffective.
    expect(collectFiles("src").length).toBeGreaterThan(30);
    expect(CORE_DIRS.flatMap(collectFiles).length).toBeGreaterThan(10);
  });
});
