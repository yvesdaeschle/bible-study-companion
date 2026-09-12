import { describe, it, expect } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { editorLivePreviewField } from "obsidian";
import { createLivePreviewEmbeds } from "../../src/editor/livePreviewEmbeds";
import { mergeSettings } from "../../src/core/settings";

/**
 * Live preview, checked without a browser.
 *
 * `EditorState` is pure computation — document, selection, decorations. Only
 * `EditorView` needs a DOM. That makes everything decided here checkable:
 * which embed is replaced, over what range, and whether the decoration counts
 * as a block.
 *
 * Why this was needed: the card used to be supplied from a ViewPlugin, and
 * CodeMirror does not accept block decorations from there —
 *
 *     RangeError: Block decorations may not be specified via plugins
 *
 * The bundle test does load the plugin and call `onload()`, but
 * `registerEditorExtension` was an empty dummy there: the extension that
 * crashes was never registered. So the check now lives here, on the extension
 * itself.
 */

const app = {
  vault: { getAbstractFileByPath: () => null, cachedRead: async () => "" },
  metadataCache: { getFirstLinkpathDest: () => null },
} as never;

function erweiterung() {
  return createLivePreviewEmbeds(app, () => mergeSettings(undefined), () => {});
}

interface Range {
  from: number;
  to: number;
  block: boolean;
}

/**
 * Every replacement the extension plans for this document.
 *
 * `EditorView.decorations` is only the name of the facet the StateField writes
 * into — it is queried on the bare state, with no view at all.
 */
function decorations(doc: string, cursor?: number): Range[] {
  const state = EditorState.create({
    doc,
    ...(cursor === undefined ? {} : { selection: { anchor: cursor } }),
    extensions: [editorLivePreviewField, erweiterung()],
  });

  const found: Range[] = [];
  for (const menge of state.facet(EditorView.decorations)) {
    const satz = typeof menge === "function" ? null : menge;
    if (!satz) continue;
    satz.between(0, doc.length, (from, to, value) => {
      found.push({ from, to, block: Boolean((value as { block?: boolean }).block) });
    });
  }
  return found;
}

describe("Live-Vorschau — Scripture-Karten", () => {
  it("ersetzt eine Einbettung, die allein in ihrer Zeile steht, als Block", () => {
    const doc = "Vorher\n\n![[1. Mose 49#14-15]]\n\nNachher";
    const [match, ...weitere] = decorations(doc);

    expect(weitere).toHaveLength(0);
    expect(match.block, "Block-Dekoration — sonst bricht die Zeilenhöhe").toBe(true);
    // The whole line, without the line break.
    expect(doc.slice(match.from, match.to)).toBe("![[1. Mose 49#14-15]]");
  });

  it("ersetzt eine Einbettung mitten im Absatz inline", () => {
    const doc = "Siehe ![[1. Mose 49#14-15]] dazu.";
    const [match] = decorations(doc);

    expect(match.block, "inline — eine Block-Dekoration risse den Absatz auf").toBe(false);
    expect(doc.slice(match.from, match.to)).toBe("![[1. Mose 49#14-15]]");
  });

  it("zeigt den Quelltext, sobald der Cursor in der Einbettung steht", () => {
    const doc = "Vorher\n\n![[1. Mose 49#14-15]]\n\nNachher";
    expect(decorations(doc, doc.indexOf("![[") + 5)).toHaveLength(0);
  });

  it("lässt eine Einbettung ohne Versangabe Obsidian", () => {
    expect(decorations("![[1. Mose 49]]")).toHaveLength(0);
  });

  it("lässt gewöhnliche Notizen, Bilder und Blockverweise in Ruhe", () => {
    expect(decorations("![[Bild.png]]\n\n[[1. Mose 49#14]]\n\n![[Notiz#^abc]]")).toHaveLength(0);
  });

  it("findet auch die letzte Einbettung eines langen Dokuments", () => {
    // The build used to run over the visible ranges only; anything outside
    // them, or exactly on a boundary, stayed unrendered.
    const doc = `${"Fülltext\n".repeat(5000)}![[1. Mose 49#14-15]]\n`;
    const match = decorations(doc);
    expect(match).toHaveLength(1);
    expect(match[0].block).toBe(true);
  });

  it("zählt die Zeilenanfänge über mehrere Einbettungen hinweg richtig", () => {
    const doc = "![[1. Mose 49#14]]\nText\n\nSiehe ![[Matthäus 24#14]] dort.\n![[Psalm 23#1-3]]";
    // Cursor on the text line — with nothing given it would sit at 0 and
    // touch the first embed, which would then rightly stay source.
    const match = decorations(doc, doc.indexOf("Text") + 2);

    expect(match.map((t) => doc.slice(t.from, t.to))).toEqual([
      "![[1. Mose 49#14]]",
      "![[Matthäus 24#14]]",
      "![[Psalm 23#1-3]]",
    ]);
    expect(match.map((t) => t.block)).toEqual([true, false, true]);
  });
});


/*
 * What sits in code is an example, not an embed.
 *
 * `buildDecorations` walked the document line by line and knew no context: a
 * `![[…#v]]` inside a fenced block or in backticks was replaced by the card,
 * in the fenced case as a block decoration in the middle of the fence. Reading
 * view showed the source at the same spot — the post-processor finds no
 * `.internal-embed` inside a rendered `<code>`. The same note looked different
 * in the two views, and it hit precisely the person who writes down in their
 * vault what the syntax is.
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
    expect(decorations(doc, 0)).toEqual([]);
  });

  it("lässt auch einen Tilden-Zaun in Ruhe", () => {
    const doc = ["~~~", "![[1. Mose 49#14-15]]", "~~~"].join("\n");
    expect(decorations(doc, 0)).toEqual([]);
  });

  it("lässt Backticks in Ruhe", () => {
    const doc = "Die Syntax lautet `![[1. Mose 49#14-15]]` — nicht mehr.";
    expect(decorations(doc, 0)).toEqual([]);
  });

  it("nimmt nach dem Ende des Zauns wieder auf", () => {
    const doc = [
      "```",
      "![[1. Mose 49#14-15]]",
      "```",
      "",
      "![[Matthäus 24#14]]",
    ].join("\n");
    const match = decorations(doc, 0);
    expect(match).toHaveLength(1);
    expect(doc.slice(match[0].from, match[0].to)).toBe("![[Matthäus 24#14]]");
  });

  it("verwechselt einen einzelnen Backtick nicht mit einer Codespanne", () => {
    const doc = "Ein Apostroph ` und dann ![[1. Mose 49#14-15]] dazu.";
    const match = decorations(doc, 0);
    expect(match).toHaveLength(1);
    expect(match[0].block, "mitten im Absatz bleibt es inline").toBe(false);
  });
});
