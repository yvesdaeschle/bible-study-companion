import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";

/**
 * Prüft das gebaute Artefakt, nicht den Quellcode.
 *
 * Obsidian lädt `main.js` als CommonJS und erwartet einen Default-Export, der
 * von `Plugin` erbt. Diese Bedingungen sieht man dem TypeScript nicht an — sie
 * entstehen erst beim Bündeln und können durch eine Änderung an
 * esbuild.config.mjs oder package.json still brechen.
 *
 * Genau das ist in Phase 0 passiert: mit `"type": "module"` in der
 * package.json hielt Node die CJS-Ausgabe für ein ES-Modul und `require`
 * existierte nicht mehr.
 *
 * Der Test überspringt sich, wenn noch nichts gebaut wurde (main.js ist
 * bewusst nicht eingecheckt).
 */

const gebaut = existsSync("main.js");

describe.skipIf(!gebaut)("Gebautes Bundle", () => {
  /** Lädt main.js mit einem gefälschten obsidian-Modul, wie Obsidian es tut. */
  function ladeBundle() {
    const require = createRequire(import.meta.url);
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const Module = require("node:module") as {
      _load: (req: string, ...rest: unknown[]) => unknown;
    };

    class Plugin {
      app: unknown;
      manifest: unknown;
      constructor(app: unknown, manifest: unknown) {
        this.app = app;
        this.manifest = manifest;
      }
    }

    const original = Module._load;
    Module._load = function (req: string, ...rest: unknown[]) {
      if (req === "obsidian") return { Plugin };
      return original.call(this, req, ...rest);
    };

    try {
      delete require.cache[require.resolve("../../main.js")];
      const modul = require("../../main.js") as Record<string, unknown>;
      return { Plugin, exportiert: (modul.default ?? modul) as new (...a: unknown[]) => unknown };
    } finally {
      Module._load = original;
    }
  }

  it("lässt sich als CommonJS laden", () => {
    expect(() => ladeBundle()).not.toThrow();
  });

  it("exportiert eine Klasse, die von Plugin erbt", () => {
    const { Plugin, exportiert } = ladeBundle();
    expect(typeof exportiert).toBe("function");
    expect(Object.getPrototypeOf(exportiert)).toBe(Plugin);
  });

  it("lädt und entlädt ohne Fehler", async () => {
    const { exportiert } = ladeBundle();
    const instanz = new exportiert({}, {}) as {
      onload: () => Promise<void>;
      onunload: () => void;
    };
    await expect(instanz.onload()).resolves.not.toThrow();
    expect(() => instanz.onunload()).not.toThrow();
  });

  it("bündelt obsidian nicht mit ein", async () => {
    const { readFileSync } = await import("node:fs");
    const inhalt = readFileSync("main.js", "utf8");
    // Obsidian stellt das Modul zur Laufzeit bereit; es muss ein require bleiben.
    expect(inhalt).toContain('require("obsidian")');
  });
});
