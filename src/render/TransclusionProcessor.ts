import { App, MarkdownRenderChild, type MarkdownPostProcessorContext } from "obsidian";
import type { BibleStudySettings } from "../core/settings";
import type { ScriptureRef } from "../core/types";
import { parseEmbedTarget } from "../core/embedParser";
import { buildEmbedViewModel } from "../core/embedViewModel";
import { readChapter } from "../obsidian/vaultAccess";
import { baueScriptureKarte, baueFehlendeKarte } from "./scriptureCard";

/**
 * Rendert `![[1. Mose 49#14-15]]` als Scripture-Karte — in der Leseansicht.
 *
 * Obsidian kann in einer Einbettung keinen Versbereich auflösen: es sucht
 * eine Überschrift namens „14-15“ und findet nichts.
 *
 * Für die Live-Vorschau reicht dieser Nachbearbeiter **nicht**. Obsidian baut
 * Einbettungen dort in einem eigenen CodeMirror-Widget, das die Liste der
 * Nachbearbeiter gar nicht erst durchläuft — nachzulesen in Obsidians app.js,
 * wo der Einbettungs-Widget den `.internal-embed`-Knoten selbst anlegt und
 * direkt an den Einbettungslader reicht. Dafür gibt es `editor/livePreviewEmbeds.ts`.
 */
export function createTransclusionProcessor(
  app: App,
  einstellungen: () => BibleStudySettings,
  /** Springt im Bibelleser an die Stelle. */
  imLeserOeffnen: (ref: ScriptureRef) => void,
) {
  return (element: HTMLElement, kontext: MarkdownPostProcessorContext): void => {
    const einbettungen = Array.from(
      element.querySelectorAll<HTMLElement>(".internal-embed[src]"),
    );

    for (const knoten of einbettungen) {
      const ziel = knoten.getAttribute("src");
      if (!ziel) continue;

      const stelle = parseEmbedTarget(ziel);
      if (!stelle) continue; // keine Bibelstelle mit Vers — Obsidian macht weiter

      // Sofort, noch vor jedem await: Obsidian geht die Nachbearbeiter durch
      // und lädt danach jede Einbettung, die noch nicht `is-loaded` trägt.
      // Ohne diese Zeile baut es dieselbe Einbettung ein zweites Mal und
      // konkurriert mit der Karte um denselben Knoten.
      knoten.addClass("is-loaded");

      kontext.addChild(
        new ScriptureEmbedChild(app, knoten, stelle, einstellungen, imLeserOeffnen),
      );
    }
  };
}

/**
 * Lebenszyklus einer einzelnen Karte.
 *
 * Als MarkdownRenderChild angemeldet, damit Obsidian sie wieder abräumt, wenn
 * der Block verschwindet — sonst blieben beim Scrollen durch ein langes
 * Dokument Zuhörer und Zeitgeber zurück.
 */
class ScriptureEmbedChild extends MarkdownRenderChild {
  constructor(
    private readonly app: App,
    container: HTMLElement,
    private readonly stelle: ScriptureRef,
    private readonly einstellungen: () => BibleStudySettings,
    private readonly imLeserOeffnen: (ref: ScriptureRef) => void,
  ) {
    super(container);
  }

  override onload(): void {
    void this.zeichne();
  }

  private async zeichne(): Promise<void> {
    const einstellungen = this.einstellungen();
    const markdown = await readChapter(
      this.app,
      this.stelle.book,
      this.stelle.chapter,
      einstellungen.bibleFolder,
    );

    // Obsidians eigene Einbettungshülle wird stumm geschaltet, nicht entfernt:
    // die Klasse bleibt, damit Themes und Obsidian selbst sich nicht wundern.
    this.containerEl.addClass("bsc-embed-host");
    this.containerEl.empty();

    if (markdown === null) {
      baueFehlendeKarte(this.containerEl, this.stelle, einstellungen);
      return;
    }

    baueScriptureKarte(
      this.containerEl,
      buildEmbedViewModel(this.stelle, markdown, einstellungen.language),
      { imLeserOeffnen: this.imLeserOeffnen },
    );
  }
}
