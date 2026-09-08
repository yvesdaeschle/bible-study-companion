import { App, editorLivePreviewField } from "obsidian";
import { RangeSetBuilder, StateField, type EditorState, type Extension } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, WidgetType } from "@codemirror/view";
import type { BibleStudySettings } from "../core/settings";
import type { ScriptureRef } from "../core/types";
import {
  findScriptureEmbeds,
  beruehrtAuswahl,
  alleinInDerZeile,
  zaunWechsel,
} from "../core/embedScanner";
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
 * **Warum ein StateField und kein ViewPlugin.** Eine Einbettung, die allein
 * in ihrer Zeile steht, wird durch eine Karte auf Blockebene ersetzt — und
 * Block-Dekorationen ändern die Höhe von Zeilen. CodeMirror nimmt sie deshalb
 * ausschliesslich aus einem StateField entgegen und wirft, sobald sie aus
 * einem ViewPlugin kommen:
 *
 *     RangeError: Block decorations may not be specified via plugins
 *
 * Das ist keine Warnung in der Konsole, sondern eine Ausnahme mitten in
 * CodeMirrors Update-Zyklus — der Editor zeichnet die Notiz danach nicht mehr.
 * Genau der dokumentierte Hauptfall war davon betroffen.
 *
 * Der Preis: ein StateField sieht keinen Sichtbereich, es geht immer über das
 * ganze Dokument. Gerechnet wird deshalb zeilenweise über `iterLines` statt
 * über eine Zeichenkette des gesamten Textes, und nur dann, wenn sich
 * wirklich etwas geändert hat. Nebenbei fällt damit ein zweiter Fehler weg:
 * eine Einbettung genau auf der Grenze zweier Sichtbereiche wurde vorher
 * übersehen.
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

  function baueDekorationen(state: EditorState): DecorationSet {
    const builder = new RangeSetBuilder<Decoration>();
    // In der Quelltextansicht bleibt der Quelltext stehen. Der zweite
    // Parameter verhindert eine Ausnahme in Editoren, in denen Obsidian das
    // Feld gar nicht anmeldet.
    if (!state.field(editorLivePreviewField, false)) return builder.finish();

    const auswahlen = state.selection.ranges;
    let zeilenAnfang = 0;
    // Eine Umzäunung erstreckt sich über Zeilen, eine Einbettung nie — der
    // Zustand muss also durch die Schleife mitwandern.
    let zaun: string | null = null;

    for (const zeilentext of state.doc.iterLines()) {
      const zaunVorher = zaun;
      zaun = zaunWechsel(zeilentext, zaun);
      // Die Zaunzeilen selbst und alles dazwischen bleiben Quelltext.
      if (zaunVorher !== null || zaun !== null) {
        zeilenAnfang += zeilentext.length + 1;
        continue;
      }

      for (const fund of findScriptureEmbeds(zeilentext)) {
        const von = zeilenAnfang + fund.from;
        const bis = zeilenAnfang + fund.to;

        // Steht der Cursor darin, zeigt die Live-Vorschau den Quelltext —
        // sonst liesse sich die Einbettung nicht mehr bearbeiten.
        if (beruehrtAuswahl(von, bis, auswahlen)) continue;

        const alsBlock = alleinInDerZeile(zeilentext, fund);
        builder.add(
          alsBlock ? zeilenAnfang : von,
          alsBlock ? zeilenAnfang + zeilentext.length : bis,
          Decoration.replace({
            widget: new ScriptureWidget(fund.ref, fund.target, alsBlock),
            block: alsBlock,
          }),
        );
      }
      zeilenAnfang += zeilentext.length + 1;
    }

    return builder.finish();
  }

  return StateField.define<DecorationSet>({
    create: (state) => baueDekorationen(state),
    update(alt, tr) {
      // Ohne Änderung am Text, an der Auswahl oder am Ansichtsmodus bleibt
      // alles, wie es ist — sonst liefe der Aufbau bei jeder Kleinigkeit.
      const modusGewechselt =
        tr.state.field(editorLivePreviewField, false) !==
        tr.startState.field(editorLivePreviewField, false);
      if (!tr.docChanged && !modusGewechselt && tr.startState.selection.eq(tr.state.selection)) {
        return alt;
      }
      return baueDekorationen(tr.state);
    },
    provide: (feld) => EditorView.decorations.from(feld),
  });
}
