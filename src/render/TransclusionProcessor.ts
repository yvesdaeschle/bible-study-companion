import { App, MarkdownRenderChild, Notice, setIcon, type MarkdownPostProcessorContext } from "obsidian";
import type { BibleStudySettings } from "../core/settings";
import { parseEmbedTarget } from "../core/embedParser";
import { buildEmbedViewModel, type ScriptureEmbedVM } from "../core/embedViewModel";
import { chapterPath } from "../core/pathResolver";
import { readChapter } from "../obsidian/vaultAccess";

/**
 * Rendert `![[1. Mose 49#14-15]]` als Scripture-Karte.
 *
 * Obsidian kann in einer Einbettung keinen Versbereich auflösen — es sucht
 * eine Überschrift namens „14-15“ und findet nichts. Der Nachbearbeiter
 * fängt solche Einbettungen ab und baut die Karte selbst.
 *
 * Bewusst nur ein Nachbearbeiter und kein zusätzliches CodeMirror-Plugin:
 * Obsidian lässt Nachbearbeiter auch über die gerenderten Blöcke der
 * Live-Vorschau laufen. Ein zweiter Mechanismus daneben würde dieselbe Karte
 * doppelt bauen.
 */
export function createTransclusionProcessor(
  app: App,
  einstellungen: () => BibleStudySettings,
  /** Springt im Bibelleser an die Stelle. */
  imLeserOeffnen: (vm: ScriptureEmbedVM) => void,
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

      const kind = new ScriptureEmbedChild(
        app,
        knoten,
        stelle,
        einstellungen,
        imLeserOeffnen,
      );
      kontext.addChild(kind);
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
    private readonly stelle: NonNullable<ReturnType<typeof parseEmbedTarget>>,
    private readonly einstellungen: () => BibleStudySettings,
    private readonly imLeserOeffnen: (vm: ScriptureEmbedVM) => void,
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
      const fehlt = this.containerEl.createDiv({ cls: "jw-scripture-embed is-missing" });
      fehlt.createDiv({
        cls: "jw-embed-body",
        text: `${this.stelle.book.name} ${this.stelle.chapter} wurde nicht gefunden.`,
      });
      fehlt.createEl("code", {
        text: chapterPath(this.stelle.book, this.stelle.chapter, einstellungen.bibleFolder),
      });
      return;
    }

    const vm = buildEmbedViewModel(this.stelle, markdown, einstellungen.language);
    this.baueKarte(vm);
  }

  private baueKarte(vm: ScriptureEmbedVM): void {
    const karte = this.containerEl.createDiv({ cls: "jw-scripture-embed" });

    const kopf = karte.createDiv({ cls: "jw-embed-meta" });

    const titel = kopf.createEl("a", { cls: "jw-embed-title", attr: { href: "#" } });
    setIcon(titel.createSpan(), "book-open");
    titel.createSpan({ text: vm.title });
    titel.onclick = (ereignis) => {
      ereignis.preventDefault();
      this.imLeserOeffnen(vm);
    };

    kopf.createSpan({ cls: "bsc-badge", text: vm.translation });

    const links = kopf.createDiv({ cls: "jw-embed-links" });
    this.externerLink(links, "jw-embed-jwl-link", "smartphone", "JW Library", vm.jwLibrary);
    this.externerLink(links, "jw-embed-wol-link", "globe", "wol.jw.org", vm.wol);

    const koerper = karte.createDiv({ cls: "jw-embed-body" });

    if (vm.verses.length === 0) {
      koerper.createSpan({
        cls: "jw-embed-empty",
        text: `Vers ${vm.missing.join(", ")} steht nicht in ${vm.ref.book.name} ${vm.ref.chapter}.`,
      });
      return;
    }

    for (const vers of vm.verses) {
      koerper.createSpan({ cls: "jw-embed-vnum", text: String(vers.number) });
      koerper.createSpan({ text: `${vers.text} ` });
    }

    if (vm.missing.length > 0) {
      koerper.createSpan({
        cls: "jw-embed-empty",
        text: ` (Vers ${vm.missing.join(", ")} nicht gefunden)`,
      });
    }
  }

  private externerLink(
    eltern: HTMLElement,
    klasse: string,
    symbol: string,
    beschriftung: string,
    ziel: string,
  ): void {
    const link = eltern.createEl("a", { cls: klasse, attr: { href: "#" } });
    setIcon(link.createSpan(), symbol);
    link.createSpan({ text: beschriftung });
    setIcon(link.createSpan({ cls: "jw-embed-ext" }), "external-link");
    link.onclick = (ereignis) => {
      ereignis.preventDefault();
      try {
        window.open(ziel);
      } catch {
        new Notice(`Konnte nicht geöffnet werden: ${ziel}`);
      }
    };
  }
}
