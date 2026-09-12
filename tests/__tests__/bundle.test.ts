import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import * as CodeMirrorState from "@codemirror/state";
import * as CodeMirrorView from "@codemirror/view";

const { EditorState, StateField } = CodeMirrorState;
const { EditorView } = CodeMirrorView;

const editorLivePreviewField = StateField.define<boolean>({
  create: () => true,
  update: (value) => value,
});

/**
 * Checks the built artefact, not the source.
 *
 * Obsidian loads `main.js` as CommonJS and expects a default export inheriting
 * from `Plugin`. You cannot see these conditions in the TypeScript — they only
 * arise at bundling time and can break silently through a change to
 * esbuild.config.mjs or package.json. That is exactly what happened in phase 0:
 * with `"type": "module"` Node took the CJS output for an ES module, and there
 * was no `require` there.
 *
 * The stand-in for `obsidian` supplies real base classes for everything that
 * is inherited from, and a dummy for every other name. That way the test does
 * not have to be updated when an API is added — but it does record which names
 * the bundle actually needs.
 *
 * Skips itself when nothing has been built yet (dist/main.js does not exist).
 */

const built = existsSync("dist/main.js");

/** Newest modification time below a directory, tests excluded. */
function newestMtime(dir: string): number {
  let newest = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      newest = Math.max(newest, newestMtime(path));
    } else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) {
      newest = Math.max(newest, statSync(path).mtimeMs);
    }
  }
  return newest;
}

class Plugin {
  app: unknown;
  manifest: unknown;
  constructor(app: unknown, manifest: unknown) {
    this.app = app;
    this.manifest = manifest;
  }
  addRibbonIcon() {
    return { addEventListener() {} };
  }
  addCommand() {}
  addSettingTab() {}
  registerView() {}
  registerEvent() {}
  registerMarkdownPostProcessor() {}
  /**
   * The editor extension is kept, not thrown away.
   *
   * This used to be an empty dummy — and precisely the extension that threw on
   * being installed was therefore never installed. The test loaded the bundle,
   * called `onload()`, reported green, and in Obsidian live preview broke on
   * every note with a scripture card.
   */
  editorErweiterungen: unknown[] = [];
  registerEditorExtension(erweiterung: unknown) {
    this.editorErweiterungen.push(erweiterung);
  }
  register(_cb: unknown) {}
  registerDomEvent(_el: unknown, _type: string, _callback: unknown, _options?: unknown) {}
  async loadData() {
    return null;
  }
  async saveData() {}
}

class ItemView {
  constructor(public leaf: unknown) {}
}
class Modal {
  constructor(public app: unknown) {}
}
class PluginSettingTab {
  constructor(
    public app: unknown,
    public plugin: unknown,
  ) {}
}
class FuzzySuggestModal {
  limit = 0;
  constructor(public app: unknown) {}
  setPlaceholder() {}
}

function ladeBundle() {
  const require = createRequire(import.meta.url);
  const Module = require("node:module") as {
    _load: (req: string, ...rest: unknown[]) => unknown;
  };

  const angefragt = new Set<string>();
  const bekannt: Record<string, unknown> = {
    Plugin,
    ItemView,
    Modal,
    PluginSettingTab,
    FuzzySuggestModal,
    // A real StateField so the bundle's editor extension can actually be
    // installed into an EditorState.
    editorLivePreviewField,
  };

  const obsidianErsatz = new Proxy(
    {},
    {
      get(_ziel, name: string | symbol) {
        if (typeof name !== "string") return undefined;
        angefragt.add(name);
        if (name in bekannt) return bekannt[name];
        // Everything else has to do both: be called as a function (setIcon,
        // normalizePath) and serve as a constructor (Notice, Menu). A class
        // cannot — it throws without `new`. An ordinary function can do both
        // and here returns its first argument, which is the most useful answer
        // for path-handling helpers.
        return function Attrappe(this: unknown, ...args: unknown[]) {
          return args[0];
        };
      },
      has() {
        return true;
      },
    },
  );

  /*
   * CodeMirror is passed through, not loaded afresh.
   *
   * The bundle fetches it via `require` (CommonJS), the test via `import` (ES
   * module) — those are two different copies of the package, and therefore two
   * different Facet objects. The bundle's decorations would land in a facet
   * the test never looks at, and the check would be silently ineffective.
   */
  const durchgereicht: Record<string, unknown> = {
    obsidian: obsidianErsatz,
    "@codemirror/state": CodeMirrorState,
    "@codemirror/view": CodeMirrorView,
  };

  const original = Module._load;
  Module._load = function (req: string, ...rest: unknown[]) {
    if (req in durchgereicht) return durchgereicht[req];
    return original.call(this, req, ...rest);
  };

  try {
    delete require.cache[require.resolve("../../dist/main.js")];
    const modul = require("../../dist/main.js") as Record<string, unknown>;
    const exported = (modul.default ?? modul) as new (...a: unknown[]) => unknown;
    return { exported, angefragt };
  } finally {
    Module._load = original;
  }
}

/**
 * Reads from the bundle which Obsidian names occur in the code.
 *
 * esbuild binds the module to a short alias (`var k = require("obsidian")`) and
 * then reaches it as `k.Notice`. Several aliases can occur, so all are
 * collected first.
 *
 * The second part of the pattern is deliberately `\w+` and not an enumeration.
 * It used to read `[A-Z]\w*|setIcon|normalizePath` — which made *every* other
 * lower-case Obsidian API invisible: requestUrl, debounce, parseYaml,
 * editorLivePreviewField, moment. The guard would have let through half of
 * what it is meant to guard. Filtering goes through the allow list, not
 * through the pattern.
 */
function statischeNamen(): Set<string> {
  const content = readFileSync("dist/main.js", "utf8");
  const aliase = new Set<string>();
  for (const match of content.matchAll(/(?:var|const|let)\s+(\w+)\s*=\s*require\("obsidian"\)/g)) {
    aliase.add(match[1]);
  }

  const namen = new Set<string>();
  for (const match of content.matchAll(/(\w+)\.(\w+)\b/g)) {
    if (aliase.has(match[1])) namen.add(match[2]);
  }
  return namen;
}

describe.skipIf(!built)("Gebautes Bundle", () => {
  it("findet die Obsidian-Aliase im Bundle", () => {
    // Proves the static search sees anything at all — otherwise the check
    // below would be silently ineffective.
    expect(statischeNamen().size).toBeGreaterThan(3);
  });

  it("lässt sich als CommonJS laden", () => {
    expect(() => ladeBundle()).not.toThrow();
  });

  it("exportiert eine Klasse, die von Plugin erbt", () => {
    const { exported } = ladeBundle();
    expect(typeof exported).toBe("function");
    expect(Object.getPrototypeOf(exported)).toBe(Plugin);
  });

  it("lädt und entlädt ohne Fehler", async () => {
    const { exported } = ladeBundle();
    // As little App as necessary: what onload actually touches.
    const app = {
      vault: {
        on: () => ({}),
        getMarkdownFiles: () => [],
        getAbstractFileByPath: () => null,
      },
      workspace: {
        on: () => ({}),
        onLayoutReady: (callback: () => void) => callback(),
        getLeavesOfType: () => [],
      },
      metadataCache: { getFileCache: () => null },
    };
    const instanz = new exported(app, {}) as {
      onload: () => Promise<void>;
      onunload: () => void;
    };
    await expect(instanz.onload()).resolves.not.toThrow();
    expect(() => instanz.onunload()).not.toThrow();
  });

  it("hängt seine Editor-Erweiterung ein, ohne dass CodeMirror sie ablehnt", async () => {
    /*
     * The case this test should have caught and long did not: the card for an
     * embed alone on its line is a block decoration — and CodeMirror only
     * accepts those from a StateField, not from a ViewPlugin:
     *
     *     RangeError: Block decorations may not be specified via plugins
     *
     * Checked against the built artefact and without a DOM: `EditorState` is
     * pure computation, only `EditorView` needs a browser.
     */
    const { exported } = ladeBundle();
    const app = {
      vault: {
        on: () => ({}),
        getMarkdownFiles: () => [],
        getAbstractFileByPath: () => null,
        cachedRead: async () => "",
      },
      workspace: {
        on: () => ({}),
        onLayoutReady: (callback: () => void) => callback(),
        getLeavesOfType: () => [],
      },
      metadataCache: { getFileCache: () => null, getFirstLinkpathDest: () => null },
    };
    const instanz = new exported(app, {}) as {
      onload: () => Promise<void>;
      editorErweiterungen: unknown[];
    };
    await instanz.onload();

    expect(instanz.editorErweiterungen.length, "eine Editor-Erweiterung").toBe(1);

    const state = EditorState.create({
      doc: "Vorher\n\n![[1. Mose 49#14-15]]\n\nNachher",
      extensions: [editorLivePreviewField, instanz.editorErweiterungen as never],
    });

    const ranges: { block: boolean }[] = [];
    for (const menge of state.facet(EditorView.decorations)) {
      if (typeof menge === "function") continue;
      menge.between(0, state.doc.length, (_from, _bis, value) => {
        ranges.push({ block: Boolean((value as { block?: boolean }).block) });
      });
    }

    expect(ranges, "die Einbettung wird übernommen").toHaveLength(1);
    expect(ranges[0].block, "und zwar als Block").toBe(true);
  });

  it("baut den Erwähnungsindex beim Start auf, nicht vorher", async () => {
    // getMarkdownFiles() only returns the whole vault after onLayoutReady.
    const { exported } = ladeBundle();
    let indexRunsBeforeLayout = false;
    let layoutFertig = false;

    const app = {
      vault: {
        on: () => ({}),
        getMarkdownFiles: () => {
          if (!layoutFertig) indexRunsBeforeLayout = true;
          return [];
        },
        getAbstractFileByPath: () => null,
      },
      workspace: {
        on: () => ({}),
        onLayoutReady: (callback: () => void) => {
          layoutFertig = true;
          callback();
        },
        getLeavesOfType: () => [],
      },
      metadataCache: { getFileCache: () => null },
    };

    const instanz = new exported(app, {}) as { onload: () => Promise<void> };
    await instanz.onload();
    expect(indexRunsBeforeLayout).toBe(false);
  });

  /*
   * Which vault events re-read the media index.
   *
   * Only `modify` was registered. Anyone creating the index file by hand, or
   * installing the plugin on a second device where sync brought the file in
   * only *after* `onLayoutReady`, saw no media at all until Obsidian
   * restarted; on delete and rename the old contents stayed put. It never came
   * up because `linkMedium` reloads by itself after creating the file — the
   * route through the event was never taken during development.
   *
   * Checked against the bundle, because the wiring sits in `main.onload` and
   * that is precisely the subject here.
   */
  it("hängt sich für den Medien-Index an alle vier Vault-Ereignisse", async () => {
    const { exported } = ladeBundle();
    const registered: string[] = [];
    const app = {
      vault: {
        on: (name: string) => {
          registered.push(name);
          return {};
        },
        getMarkdownFiles: () => [],
        getAbstractFileByPath: () => null,
      },
      workspace: {
        on: () => ({}),
        onLayoutReady: (callback: () => void) => callback(),
        getLeavesOfType: () => [],
      },
      metadataCache: { getFileCache: () => null },
    };

    const instanz = new exported(app, {}) as {
      onload: () => Promise<void>;
      onunload: () => void;
    };
    await instanz.onload();

    // The mention index registers the same four. What matters is that each
    // occurs twice — once for it, once for the media.
    for (const event of ["modify", "create", "delete", "rename"]) {
      const wieOft = registered.filter((e) => e === event).length;
      expect(wieOft, `${event} — angemeldet: ${registered.join(", ")}`).toBeGreaterThanOrEqual(2);
    }
    instanz.onunload();
  });

  it("ist nicht älter als die Quellen", () => {
    // Every other check here applies to the built artefact. If that is stale,
    // they check yesterday's state and still report green. `npm test`
    // therefore builds first; anyone calling `vitest run` directly sees here
    // that they are checking an old main.js.
    const builtAt = statSync("dist/main.js").mtimeMs;
    const newestSource = newestMtime("src");
    expect(
      builtAt,
      "main.js ist älter als src/ — vor dem Testen `npm run build` laufen lassen",
    ).toBeGreaterThanOrEqual(newestSource);
  });

  it("bündelt obsidian nicht mit ein", () => {
    expect(readFileSync("dist/main.js", "utf8")).toContain('require("obsidian")');
  });

  it("bündelt die eigene Fachlogik mit ein", () => {
    // Without the book data the core would not be wired up.
    const content = readFileSync("dist/main.js", "utf8");
    expect(content).toContain("Offenbarung");
    expect(content).toContain("bible-reader-view");
  });

  it("kommt mit den erwarteten Obsidian-Namen aus", () => {
    // Two sources together, because neither is enough alone:
    //
    //   At runtime you only see what is touched on load and in onload — an API
    //   that only comes into play on a button click would go unnoticed.
    //
    //   Statically you see everything, but only through the aliases esbuild
    //   assigns to the require.
    const { angefragt } = ladeBundle();
    for (const name of statischeNamen()) angefragt.add(name);

    const erlaubt = new Set([
      "Plugin",
      "ItemView",
      "Modal",
      "PluginSettingTab",
      "FuzzySuggestModal",
      "MarkdownRenderChild",
      "MarkdownRenderer",
      "Component",
      "MarkdownView",
      "Platform",
      "Setting",
      "Menu",
      "Notice",
      "TFile",
      "TFolder",
      "WorkspaceLeaf",
      "setIcon",
      "normalizePath",
      "parseYaml",
      "editorLivePreviewField",
      "Scope",
      "__esModule",
      "default",
    ]);
    const unerwartet = [...angefragt].filter((n) => !erlaubt.has(n));
    expect(unerwartet, "Neue Obsidian-API in Gebrauch — Liste ergänzen").toEqual([]);
  });
});
