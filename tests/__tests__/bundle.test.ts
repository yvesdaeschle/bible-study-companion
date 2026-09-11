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
  update: (wert) => wert,
});

/**
 * Prüft das gebaute Artefakt, nicht den Quellcode.
 *
 * Obsidian lädt `main.js` als CommonJS und erwartet einen Default-Export, der
 * von `Plugin` erbt. Diese Bedingungen sieht man dem TypeScript nicht an — sie
 * entstehen erst beim Bündeln und können durch eine Änderung an
 * esbuild.config.mjs oder package.json still brechen. Genau das ist in Phase 0
 * passiert: mit `"type": "module"` hielt Node die CJS-Ausgabe für ein
 * ES-Modul, und `require` gab es dort nicht.
 *
 * Der Ersatz für `obsidian` liefert echte Basisklassen für alles, wovon geerbt
 * wird, und für jeden weiteren Namen eine Attrappe. Dadurch muss der Test beim
 * Hinzufügen einer API nicht nachgezogen werden — er hält aber fest, welche
 * Namen das Bundle tatsächlich braucht.
 *
 * Überspringt sich, wenn noch nichts gebaut wurde (dist/main.js existiert nicht).
 */

const gebaut = existsSync("dist/main.js");

/** Jüngstes Änderungsdatum unterhalb eines Verzeichnisses, Tests ausgenommen. */
function neuestesAenderungsdatum(verzeichnis: string): number {
  let neuestes = 0;
  for (const eintrag of readdirSync(verzeichnis, { withFileTypes: true })) {
    const pfad = join(verzeichnis, eintrag.name);
    if (eintrag.isDirectory()) {
      neuestes = Math.max(neuestes, neuestesAenderungsdatum(pfad));
    } else if (eintrag.name.endsWith(".ts") && !eintrag.name.endsWith(".test.ts")) {
      neuestes = Math.max(neuestes, statSync(pfad).mtimeMs);
    }
  }
  return neuestes;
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
   * Die Editor-Erweiterung wird aufgehoben, nicht weggeworfen.
   *
   * Sie war hier einmal eine leere Attrappe — und genau die Erweiterung, die
   * beim Einhängen eine Ausnahme warf, wurde dadurch nie eingehängt. Der Test
   * lud das Bundle, rief `onload()`, meldete grün, und in Obsidian brach die
   * Live-Vorschau bei jeder Notiz mit einer Scripture-Karte.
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
    // Ein echtes StateField, damit sich die Editor-Erweiterung des Bundles
    // tatsächlich in einen EditorState hängen lässt.
    editorLivePreviewField,
  };

  const obsidianErsatz = new Proxy(
    {},
    {
      get(_ziel, name: string | symbol) {
        if (typeof name !== "string") return undefined;
        angefragt.add(name);
        if (name in bekannt) return bekannt[name];
        // Alles Übrige muss beides können: als Funktion gerufen werden
        // (setIcon, normalizePath) und als Konstruktor dienen (Notice, Menu).
        // Eine Klasse kann das nicht — sie wirft ohne `new`. Eine gewöhnliche
        // Funktion kann beides und gibt hier ihr erstes Argument zurück, was
        // für pfadverarbeitende Helfer die brauchbarste Antwort ist.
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
   * CodeMirror wird durchgereicht, nicht neu geladen.
   *
   * Das Bundle holt es über `require` (CommonJS), der Test über `import`
   * (ES-Modul) — das sind zwei verschiedene Kopien des Pakets, und damit auch
   * zwei verschiedene Facet-Objekte. Die Dekorationen des Bundles landeten
   * dann in einem Facet, das der Test nie ansieht, und die Prüfung wäre
   * stillschweigend wirkungslos.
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
    const exportiert = (modul.default ?? modul) as new (...a: unknown[]) => unknown;
    return { exportiert, angefragt };
  } finally {
    Module._load = original;
  }
}

/**
 * Liest aus dem Bundle, welche Obsidian-Namen im Code vorkommen.
 *
 * esbuild bindet das Modul an einen kurzen Alias (`var k = require("obsidian")`)
 * und greift danach als `k.Notice` darauf zu. Es können mehrere Aliase
 * auftreten, deshalb werden erst alle gesammelt.
 *
 * Der zweite Teil des Musters ist bewusst `\w+` und keine Aufzählung. Vorher
 * stand dort `[A-Z]\w*|setIcon|normalizePath` — damit war *jede* andere
 * kleingeschriebene Obsidian-API unsichtbar: requestUrl, debounce, parseYaml,
 * editorLivePreviewField, moment. Der Wächter hätte die Hälfte dessen
 * durchgelassen, was er bewachen soll. Gefiltert wird über die Erlaubnisliste,
 * nicht über das Muster.
 */
function statischeNamen(): Set<string> {
  const inhalt = readFileSync("dist/main.js", "utf8");
  const aliase = new Set<string>();
  for (const treffer of inhalt.matchAll(/(?:var|const|let)\s+(\w+)\s*=\s*require\("obsidian"\)/g)) {
    aliase.add(treffer[1]);
  }

  const namen = new Set<string>();
  for (const treffer of inhalt.matchAll(/(\w+)\.(\w+)\b/g)) {
    if (aliase.has(treffer[1])) namen.add(treffer[2]);
  }
  return namen;
}

describe.skipIf(!gebaut)("Gebautes Bundle", () => {
  it("findet die Obsidian-Aliase im Bundle", () => {
    // Belegt, dass die statische Suche überhaupt etwas sieht — sonst wäre die
    // Prüfung darunter stillschweigend wirkungslos.
    expect(statischeNamen().size).toBeGreaterThan(3);
  });

  it("lässt sich als CommonJS laden", () => {
    expect(() => ladeBundle()).not.toThrow();
  });

  it("exportiert eine Klasse, die von Plugin erbt", () => {
    const { exportiert } = ladeBundle();
    expect(typeof exportiert).toBe("function");
    expect(Object.getPrototypeOf(exportiert)).toBe(Plugin);
  });

  it("lädt und entlädt ohne Fehler", async () => {
    const { exportiert } = ladeBundle();
    // So wenig App wie nötig: was onload tatsächlich anfasst.
    const app = {
      vault: {
        on: () => ({}),
        getMarkdownFiles: () => [],
        getAbstractFileByPath: () => null,
      },
      workspace: {
        on: () => ({}),
        onLayoutReady: (rueckruf: () => void) => rueckruf(),
        getLeavesOfType: () => [],
      },
      metadataCache: { getFileCache: () => null },
    };
    const instanz = new exportiert(app, {}) as {
      onload: () => Promise<void>;
      onunload: () => void;
    };
    await expect(instanz.onload()).resolves.not.toThrow();
    expect(() => instanz.onunload()).not.toThrow();
  });

  it("hängt seine Editor-Erweiterung ein, ohne dass CodeMirror sie ablehnt", async () => {
    /*
     * Der Fall, den dieser Test hätte fangen müssen und lange nicht fing:
     * die Karte für eine Einbettung, die allein in ihrer Zeile steht, ist
     * eine Block-Dekoration — und die nimmt CodeMirror nur aus einem
     * StateField entgegen, nicht aus einem ViewPlugin:
     *
     *     RangeError: Block decorations may not be specified via plugins
     *
     * Geprüft wird am gebauten Artefakt und ohne DOM: `EditorState` ist reine
     * Rechnung, erst `EditorView` braucht einen Browser.
     */
    const { exportiert } = ladeBundle();
    const app = {
      vault: {
        on: () => ({}),
        getMarkdownFiles: () => [],
        getAbstractFileByPath: () => null,
        cachedRead: async () => "",
      },
      workspace: {
        on: () => ({}),
        onLayoutReady: (rueckruf: () => void) => rueckruf(),
        getLeavesOfType: () => [],
      },
      metadataCache: { getFileCache: () => null, getFirstLinkpathDest: () => null },
    };
    const instanz = new exportiert(app, {}) as {
      onload: () => Promise<void>;
      editorErweiterungen: unknown[];
    };
    await instanz.onload();

    expect(instanz.editorErweiterungen.length, "eine Editor-Erweiterung").toBe(1);

    const state = EditorState.create({
      doc: "Vorher\n\n![[1. Mose 49#14-15]]\n\nNachher",
      extensions: [editorLivePreviewField, instanz.editorErweiterungen as never],
    });

    const bereiche: { block: boolean }[] = [];
    for (const menge of state.facet(EditorView.decorations)) {
      if (typeof menge === "function") continue;
      menge.between(0, state.doc.length, (_von, _bis, wert) => {
        bereiche.push({ block: Boolean((wert as { block?: boolean }).block) });
      });
    }

    expect(bereiche, "die Einbettung wird übernommen").toHaveLength(1);
    expect(bereiche[0].block, "und zwar als Block").toBe(true);
  });

  it("baut den Erwähnungsindex beim Start auf, nicht vorher", async () => {
    // getMarkdownFiles() liefert erst nach onLayoutReady den ganzen Vault.
    const { exportiert } = ladeBundle();
    let indexLaeuftVorLayout = false;
    let layoutFertig = false;

    const app = {
      vault: {
        on: () => ({}),
        getMarkdownFiles: () => {
          if (!layoutFertig) indexLaeuftVorLayout = true;
          return [];
        },
        getAbstractFileByPath: () => null,
      },
      workspace: {
        on: () => ({}),
        onLayoutReady: (rueckruf: () => void) => {
          layoutFertig = true;
          rueckruf();
        },
        getLeavesOfType: () => [],
      },
      metadataCache: { getFileCache: () => null },
    };

    const instanz = new exportiert(app, {}) as { onload: () => Promise<void> };
    await instanz.onload();
    expect(indexLaeuftVorLayout).toBe(false);
  });

  /*
   * Welche Vault-Ereignisse den Medien-Index neu einlesen.
   *
   * Registriert war nur `modify`. Wer die Indexdatei von Hand anlegte, oder
   * wer das Plugin auf einem zweiten Gerät installierte und die
   * Synchronisation die Datei erst *nach* `onLayoutReady` hereinbrachte, sah
   * gar keine Medien, bis Obsidian neu startete; beim Löschen und Umbenennen
   * blieb der alte Bestand stehen. Aufgefallen ist es nie, weil `verknuepfe`
   * nach dem eigenen Anlegen selbst neu lädt — der Weg über das Ereignis wurde
   * beim Entwickeln nie betreten.
   *
   * Geprüft am Bundle, weil die Verdrahtung in `main.onload` sitzt und genau
   * die hier der Gegenstand ist.
   */
  it("hängt sich für den Medien-Index an alle vier Vault-Ereignisse", async () => {
    const { exportiert } = ladeBundle();
    const angemeldet: string[] = [];
    const app = {
      vault: {
        on: (name: string) => {
          angemeldet.push(name);
          return {};
        },
        getMarkdownFiles: () => [],
        getAbstractFileByPath: () => null,
      },
      workspace: {
        on: () => ({}),
        onLayoutReady: (rueckruf: () => void) => rueckruf(),
        getLeavesOfType: () => [],
      },
      metadataCache: { getFileCache: () => null },
    };

    const instanz = new exportiert(app, {}) as {
      onload: () => Promise<void>;
      onunload: () => void;
    };
    await instanz.onload();

    // Der Erwähnungsindex meldet dieselben vier an. Entscheidend ist, dass
    // jedes zweimal vorkommt — einmal für ihn, einmal für die Medien.
    for (const ereignis of ["modify", "create", "delete", "rename"]) {
      const wieOft = angemeldet.filter((e) => e === ereignis).length;
      expect(wieOft, `${ereignis} — angemeldet: ${angemeldet.join(", ")}`).toBeGreaterThanOrEqual(2);
    }
    instanz.onunload();
  });

  it("ist nicht älter als die Quellen", () => {
    // Alle anderen Prüfungen hier gelten dem gebauten Artefakt. Ist es
    // veraltet, prüfen sie den Stand von gestern und melden trotzdem grün.
    // `npm test` baut deshalb vorher; wer `vitest run` direkt aufruft, sieht
    // hier, dass er ein altes main.js prüft.
    const gebautAm = statSync("dist/main.js").mtimeMs;
    const juengsteQuelle = neuestesAenderungsdatum("src");
    expect(
      gebautAm,
      "main.js ist älter als src/ — vor dem Testen `npm run build` laufen lassen",
    ).toBeGreaterThanOrEqual(juengsteQuelle);
  });

  it("bündelt obsidian nicht mit ein", () => {
    expect(readFileSync("dist/main.js", "utf8")).toContain('require("obsidian")');
  });

  it("bündelt die eigene Fachlogik mit ein", () => {
    // Ohne die Bücherdaten wäre der Kern nicht verdrahtet.
    const inhalt = readFileSync("dist/main.js", "utf8");
    expect(inhalt).toContain("Offenbarung");
    expect(inhalt).toContain("bible-reader-view");
  });

  it("kommt mit den erwarteten Obsidian-Namen aus", () => {
    // Zwei Quellen zusammen, weil keine allein genügt:
    //
    //   Zur Laufzeit sieht man nur, was beim Laden und in onload angefasst
    //   wird — eine API, die erst beim Klick auf einen Knopf zum Zug kommt,
    //   bliebe unbemerkt.
    //
    //   Statisch sieht man alles, aber nur über die Aliase, die esbuild dem
    //   require zuweist.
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
