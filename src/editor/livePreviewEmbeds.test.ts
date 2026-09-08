import { describe, it, expect } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { editorLivePreviewField } from "obsidian";
import { createLivePreviewEmbeds } from "./livePreviewEmbeds";
import { mergeSettings } from "../core/settings";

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
