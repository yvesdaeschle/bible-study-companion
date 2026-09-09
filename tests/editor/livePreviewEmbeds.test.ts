import { describe, it, expect } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { editorLivePreviewField } from "obsidian";
import { createLivePreviewEmbeds } from "../../src/editor/livePreviewEmbeds";
import { mergeSettings } from "../../src/core/settings";

/**
 * Die Live-Vorschau, geprüft ohne Browser.
 *
 * `EditorState` ist reine Rechnung — Dokument, Auswahl, Dekorationen. Erst
 * `EditorView` braucht ein DOM. Damit lässt sich alles prüfen, was hier
 * entschieden wird: welche Einbettung ersetzt wird, über welchen Bereich, und
 * ob die Dekoration als Block gilt.
 *
 * Warum das nötig war: die Karte wurde vorher aus einem ViewPlugin geliefert,
 * und CodeMirror nimmt Block-Dekorationen von dort nicht entgegen —
 *
 *     RangeError: Block decorations may not be specified via plugins
 *
 * Der Bundle-Test lädt das Plugin zwar und ruft `onload()`, aber
 * `registerEditorExtension` war dort eine leere Attrappe: die Erweiterung,
 * die abstürzt, wurde nie angemeldet. Deshalb steht die Prüfung jetzt hier,
 * an der Erweiterung selbst.
 */

const app = {
  vault: { getAbstractFileByPath: () => null, cachedRead: async () => "" },
  metadataCache: { getFirstLinkpathDest: () => null },
} as never;

function erweiterung() {
  return createLivePreviewEmbeds(app, () => mergeSettings(undefined), () => {});
}

interface Bereich {
  von: number;
  bis: number;
  block: boolean;
}

/**
 * Alle Ersetzungen, die die Erweiterung für dieses Dokument vorsieht.
 *
 * `EditorView.decorations` ist nur der Name des Facets, in das das StateField
 * schreibt — abgefragt wird es am reinen State, ganz ohne Ansicht.
 */
function dekorationen(doc: string, cursor?: number): Bereich[] {
  const state = EditorState.create({
    doc,
    ...(cursor === undefined ? {} : { selection: { anchor: cursor } }),
    extensions: [editorLivePreviewField, erweiterung()],
  });

  const gefunden: Bereich[] = [];
  for (const menge of state.facet(EditorView.decorations)) {
    const satz = typeof menge === "function" ? null : menge;
    if (!satz) continue;
    satz.between(0, doc.length, (von, bis, wert) => {
      gefunden.push({ von, bis, block: Boolean((wert as { block?: boolean }).block) });
    });
  }
  return gefunden;
}

describe("Live-Vorschau — Scripture-Karten", () => {
  it("ersetzt eine Einbettung, die allein in ihrer Zeile steht, als Block", () => {
    const doc = "Vorher\n\n![[1. Mose 49#14-15]]\n\nNachher";
    const [treffer, ...weitere] = dekorationen(doc);

    expect(weitere).toHaveLength(0);
    expect(treffer.block, "Block-Dekoration — sonst bricht die Zeilenhöhe").toBe(true);
    // Die ganze Zeile, ohne den Zeilenumbruch.
    expect(doc.slice(treffer.von, treffer.bis)).toBe("![[1. Mose 49#14-15]]");
  });

  it("ersetzt eine Einbettung mitten im Absatz inline", () => {
    const doc = "Siehe ![[1. Mose 49#14-15]] dazu.";
    const [treffer] = dekorationen(doc);

    expect(treffer.block, "inline — eine Block-Dekoration risse den Absatz auf").toBe(false);
    expect(doc.slice(treffer.von, treffer.bis)).toBe("![[1. Mose 49#14-15]]");
  });

  it("zeigt den Quelltext, sobald der Cursor in der Einbettung steht", () => {
    const doc = "Vorher\n\n![[1. Mose 49#14-15]]\n\nNachher";
    expect(dekorationen(doc, doc.indexOf("![[") + 5)).toHaveLength(0);
  });

  it("lässt eine Einbettung ohne Versangabe Obsidian", () => {
    expect(dekorationen("![[1. Mose 49]]")).toHaveLength(0);
  });

  it("lässt gewöhnliche Notizen, Bilder und Blockverweise in Ruhe", () => {
    expect(dekorationen("![[Bild.png]]\n\n[[1. Mose 49#14]]\n\n![[Notiz#^abc]]")).toHaveLength(0);
  });

  it("findet auch die letzte Einbettung eines langen Dokuments", () => {
    // Vorher lief der Aufbau nur über die sichtbaren Bereiche; was
    // ausserhalb lag oder genau auf einer Grenze, blieb ungerendert.
    const doc = `${"Fülltext\n".repeat(5000)}![[1. Mose 49#14-15]]\n`;
    const treffer = dekorationen(doc);
    expect(treffer).toHaveLength(1);
    expect(treffer[0].block).toBe(true);
  });

  it("zählt die Zeilenanfänge über mehrere Einbettungen hinweg richtig", () => {
    const doc = "![[1. Mose 49#14]]\nText\n\nSiehe ![[Matthäus 24#14]] dort.\n![[Psalm 23#1-3]]";
    // Cursor auf die Textzeile — ohne Angabe stünde er auf 0 und berührte
    // damit die erste Einbettung, die dann zu Recht als Quelltext bliebe.
    const treffer = dekorationen(doc, doc.indexOf("Text") + 2);

    expect(treffer.map((t) => doc.slice(t.von, t.bis))).toEqual([
      "![[1. Mose 49#14]]",
      "![[Matthäus 24#14]]",
      "![[Psalm 23#1-3]]",
    ]);
    expect(treffer.map((t) => t.block)).toEqual([true, false, true]);
  });
});


/*
 * Was in Code steht, ist ein Beispiel und keine Einbettung.
 *
 * `baueDekorationen` ging zeilenweise über das Dokument und kannte keinen
 * Kontext: ein `![[…#v]]` in einem umzäunten Block oder in Backticks wurde
 * durch die Karte ersetzt, im Blockfall als Block-Dekoration mitten im Zaun.
 * Die Leseansicht zeigte an derselben Stelle den Quelltext — der
 * Nachbearbeiter findet im gerenderten `<code>` keinen `.internal-embed`.
 * Dieselbe Notiz sah in beiden Ansichten anders aus, und getroffen hat es
 * ausgerechnet den, der im Vault aufschreibt, wie die Syntax lautet.
 */
describe("Live-Vorschau — Einbettungssyntax als Beispiel", () => {
  it("lässt einen umzäunten Codeblock in Ruhe", () => {
    const doc = [
      "So schreibt man eine Scripture-Karte:",
      "",
      "```markdown",
      "![[1. Mose 49#14-15]]",
      "```",
      "",
      "Fertig.",
    ].join("\n");
    expect(dekorationen(doc, 0)).toEqual([]);
  });

  it("lässt auch einen Tilden-Zaun in Ruhe", () => {
    const doc = ["~~~", "![[1. Mose 49#14-15]]", "~~~"].join("\n");
    expect(dekorationen(doc, 0)).toEqual([]);
  });

  it("lässt Backticks in Ruhe", () => {
    const doc = "Die Syntax lautet `![[1. Mose 49#14-15]]` — nicht mehr.";
    expect(dekorationen(doc, 0)).toEqual([]);
  });

  it("nimmt nach dem Ende des Zauns wieder auf", () => {
    const doc = [
      "```",
      "![[1. Mose 49#14-15]]",
      "```",
      "",
      "![[Matthäus 24#14]]",
    ].join("\n");
    const treffer = dekorationen(doc, 0);
    expect(treffer).toHaveLength(1);
    expect(doc.slice(treffer[0].von, treffer[0].bis)).toBe("![[Matthäus 24#14]]");
  });

  it("verwechselt einen einzelnen Backtick nicht mit einer Codespanne", () => {
    const doc = "Ein Apostroph ` und dann ![[1. Mose 49#14-15]] dazu.";
    const treffer = dekorationen(doc, 0);
    expect(treffer).toHaveLength(1);
    expect(treffer[0].block, "mitten im Absatz bleibt es inline").toBe(false);
  });
});
