import { describe, it, expect, beforeEach } from "vitest";
import { TFile } from "obsidian";
import { QuickInsertModal } from "../../src/modals/QuickInsertModal";
import { mergeSettings } from "../../src/core/settings";
import { El } from "./support/fakedom";

/**
 * Quick-Insert und der noch nicht gelesene Vers.
 *
 * `lese()` setzt `this.stelle` synchron, `this.verse` erst nach dem
 * Dateizugriff. `fuehreAus("quote")` prüfte nur `this.stelle`. Wer die
 * *vorbelegte* Stelle mit ⇧↵ bestätigte, bevor die Kapiteldatei gelesen war,
 * bekam einen Zitatblock ohne Verstext — ohne Meldung, ohne Hinweis. Der
 * schnellste Weg (Stelle im Text markieren, Kürzel, bestätigen) ist genau der
 * gefährdete, und für den ist die Vorbelegung ja da.
 */

// fakedom kennt kein <input>.select().
(El.prototype as any).select = () => {};

const KAPITEL = `# 1. Mose 49

###### 14
Ịssachar ist ein Esel mit starken Knochen.

###### 15
Er wird sehen, dass der Ruheort gut ist.
`;

function baueApp(leseDauerMs: number, markdown: string | null = KAPITEL) {
  const eingefuegt: string[] = [];
  const datei = Object.assign(new TFile(), {
    path: "Resources/Bibel/01 1. Mose/1. Mose 49.md",
    basename: "1. Mose 49",
    extension: "md",
  });
  const editor = {
    getSelection: () => "",
    replaceSelection: (t: string) => eingefuegt.push(t),
  };
  const app = {
    workspace: {
      getActiveViewOfType: () => ({ editor, leaf: {} }),
      setActiveLeaf: () => {},
    },
    vault: {
      getAbstractFileByPath: (p: string) =>
        markdown !== null && p === datei.path ? datei : null,
      cachedRead: () =>
        new Promise<string>((res) => setTimeout(() => res(markdown ?? ""), leseDauerMs)),
    },
  } as any;
  return { app, eingefuegt };
}

function oeffne(app: unknown, vorbelegung: string) {
  const modal = new QuickInsertModal(
    app as never,
    () => mergeSettings(undefined),
    () => {},
    vorbelegung,
  );
  modal.open();
  return modal;
}

describe("QuickInsertModal — sofort bestätigt, bevor die Datei gelesen ist", () => {
  beforeEach(() => { (globalThis as any).__notices = []; });

  it("wartet auf den Verstext, statt ein leeres Zitat einzufügen", async () => {
    // 40 ms: eine kalte Datei auf einer langsamen Platte, oder ein Vault in
    // der Cloud.
    const { app, eingefuegt } = baueApp(40);
    const modal = oeffne(app, "1Mo 49:14-15");

    await (modal as any).fuehreAus("quote");

    expect(eingefuegt).toHaveLength(1);
    expect(eingefuegt[0]).toContain("Ịssachar");
    expect(eingefuegt[0]).toContain("Er wird sehen");
  });

  it("liefert dasselbe, wenn die Lesezeit ohnehin abgewartet wurde", async () => {
    const { app, eingefuegt } = baueApp(40);
    const modal = oeffne(app, "1Mo 49:14-15");
    await new Promise((r) => setTimeout(r, 120));

    await (modal as any).fuehreAus("quote");

    expect(eingefuegt[0]).toContain("Ịssachar");
  });

  it("sagt es, statt einen leeren Zitatblock zu schreiben, wenn die Datei fehlt", async () => {
    const { app, eingefuegt } = baueApp(5, null);
    const modal = oeffne(app, "1Mo 49:14-15");

    await (modal as any).fuehreAus("quote");

    expect(eingefuegt, "nichts eingefügt").toHaveLength(0);
    expect(((globalThis as any).__notices ?? []).join(" ")).toContain("nicht gelesen werden");
  });

  it("Link und Einbettung brauchen den Wortlaut nicht und gehen weiterhin sofort", async () => {
    const { app, eingefuegt } = baueApp(5, null);
    const modal = oeffne(app, "1Mo 49:14-15");

    await (modal as any).fuehreAus("link");
    await (modal as any).fuehreAus("embed");

    expect(eingefuegt).toEqual([
      "[[1. Mose 49#14|1Mo 49:14, 15]]",
      "![[1. Mose 49#14-15]]",
    ]);
  });

  it("fällt bei Enter ohne offenen Editor auf 'open' zurück", async () => {
    let geoeffnet: any = null;
    const app = {
      workspace: {
        getActiveViewOfType: () => null,
        setActiveLeaf: () => {},
      },
      vault: {
        getAbstractFileByPath: () => null,
        cachedRead: () => Promise.resolve(""),
      },
    } as any;

    const modal = new QuickInsertModal(
      app,
      () => mergeSettings(undefined),
      (ref) => { geoeffnet = ref; },
      "1Mo 49:14",
    );
    modal.open();

    // Tastendruck Enter simulieren
    let prevented = false;
    (modal as any).beiTaste({
      key: "Enter",
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      preventDefault: () => { prevented = true; },
    } as any);

    // Auf den Lesevorgang warten
    await (modal as any).laden;

    expect(prevented).toBe(true);
    expect(geoeffnet).not.toBeNull();
    expect(geoeffnet?.book?.shortName).toBe("1Mo");
    expect(geoeffnet?.chapter).toBe(49);
    expect(geoeffnet?.startVerse).toBe(14);
  });
});
