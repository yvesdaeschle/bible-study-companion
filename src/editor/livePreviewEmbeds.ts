import { App, editorLivePreviewField } from "obsidian";
import { RangeSetBuilder, type Extension } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  type EditorView,
  type PluginValue,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from "@codemirror/view";
import type { BibleStudySettings } from "../core/settings";
import type { ScriptureRef } from "../core/types";
import { findScriptureEmbeds, beruehrtAuswahl } from "../core/embedScanner";
import { buildEmbedViewModel } from "../core/embedViewModel";
import { readChapter } from "../obsidian/vaultAccess";
import { baueScriptureKarte, baueFehlendeKarte } from "../render/scriptureCard";

/**
 * Scripture-Karten in der Live-Vorschau.
 *
 * Warum das nötig ist, obwohl es schon einen Markdown-Nachbearbeiter gibt:
 * In der Live-Vorschau baut Obsidian Einbettungen in einem eigenen
 * CodeMirror-Widget. Dieses Widget legt den `.internal-embed`-Knoten selbst an
 * und reicht ihn direkt an den Einbettungslader — die Liste der
 * Nachbearbeiter wird dabei nie durchlaufen. Der Nachbearbeiter greift
 * deshalb nur in der Leseansicht (und, weil die über den allgemeinen
 * Blockrenderer läuft, in Callouts). Ein `![[1. Mose 49#14-15]]` auf einer
 * eigenen Zeile im Editor blieb ohne dieses Plugin Obsidians Fehlermeldung
 * „konnte Überschrift 14-15 nicht finden“.
 *
 * Der Adapter bleibt dünn: *welche* Einbettung übernommen wird, entscheidet
 * `core/embedScanner`, *was* auf der Karte steht `core/embedViewModel`, und
 * gebaut wird sie von `render/scriptureCard` — derselben Funktion, die auch
 * der Nachbearbeiter benutzt.
 */
export function createLivePreviewEmbeds(
  app: App,
  einstellungen: () => BibleStudySettings,
  imLeserOeffnen: (ref: ScriptureRef) => void,
): Extension {
  class ScriptureWidget extends WidgetType {
    constructor(
      private readonly ref: ScriptureRef,
      private readonly quelle: string,
      /** Steht die Einbettung allein in ihrer Zeile? */
      private readonly alsBlock: boolean,
    ) {
      super();
    }

    /**
     * Zwei Widgets gelten als gleich, wenn sie dieselbe Stelle zeigen.
     *
     * Ohne das baute CodeMirror bei jedem Tastendruck im Dokument alle Karten
     * neu auf — samt neuem Lesevorgang und sichtbarem Flackern.
     */
    override eq(anderer: ScriptureWidget): boolean {
      return anderer.quelle === this.quelle && anderer.alsBlock === this.alsBlock;
    }

    override toDOM(): HTMLElement {
      // Eine Block-Dekoration verlangt ein Element auf Blockebene; steht die
      // Einbettung mitten in einem Absatz, muss es inline bleiben.
      const huelle = this.alsBlock
        ? createDiv({ cls: "bsc-embed-host cm-embed-block" })
        : createSpan({ cls: "bsc-embed-host is-inline" });
      // Der Inhalt kommt aus einem Lesevorgang und damit erst später;
      // CodeMirror-Widgets müssen synchron ein Element liefern.
      void this.fuelle(huelle);
      return huelle;
    }

    private async fuelle(huelle: HTMLElement): Promise<void> {
      const konfig = einstellungen();
      const markdown = await readChapter(app, this.ref.book, this.ref.chapter, konfig.bibleFolder);
      huelle.empty();

      if (markdown === null) {
        baueFehlendeKarte(huelle, this.ref, konfig);
        return;
      }
      baueScriptureKarte(
        huelle,
        buildEmbedViewModel(this.ref, markdown, konfig.language),
        { imLeserOeffnen },
      );
    }

    /** Klicks gehören der Karte, nicht dem Editor. */
    override ignoreEvent(): boolean {
      return true;
    }
  }

  function baueDekorationen(view: EditorView): DecorationSet {
    const builder = new RangeSetBuilder<Decoration>();
    // In der Quelltextansicht bleibt der Quelltext stehen.
    if (!view.state.field(editorLivePreviewField)) return builder.finish();

    const auswahlen = view.state.selection.ranges;

    for (const bereich of view.visibleRanges) {
      const text = view.state.doc.sliceString(bereich.from, bereich.to);

      for (const fund of findScriptureEmbeds(text)) {
        const from = bereich.from + fund.from;
        const to = bereich.from + fund.to;

        // Steht der Cursor darin, zeigt die Live-Vorschau den Quelltext —
        // sonst liesse sich die Einbettung nicht mehr bearbeiten.
        if (beruehrtAuswahl(from, to, auswahlen)) continue;

        const zeile = view.state.doc.lineAt(from);
        const alleineInDerZeile = zeile.text.trim() === view.state.doc.sliceString(from, to).trim();

        builder.add(
          alleineInDerZeile ? zeile.from : from,
          alleineInDerZeile ? zeile.to : to,
          Decoration.replace({
            widget: new ScriptureWidget(fund.ref, fund.target, alleineInDerZeile),
            block: alleineInDerZeile,
          }),
        );
      }
    }

    return builder.finish();
  }

  return ViewPlugin.fromClass(
    class implements PluginValue {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = baueDekorationen(view);
      }

      update(update: ViewUpdate): void {
        if (update.docChanged || update.viewportChanged || update.selectionSet) {
          this.decorations = baueDekorationen(update.view);
        }
      }
    },
    { decorations: (wert) => wert.decorations },
  );
}
