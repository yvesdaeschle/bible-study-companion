import { App, Component, MarkdownRenderer, setIcon } from "obsidian";
import { markiereFundstelle } from "../core/snippetExtractor";
import { linkZiel } from "../core/mentionScanner";
import { ueberdeckenderOrdner } from "../core/pathResolver";
import type { MentionHit } from "../indexers/VaultVerseIndexer";
import { openNote, oeffneBeiZeile } from "../obsidian/noteManager";
import { hoverVorschauImBereich, hoverVorschauFuer } from "./hoverPreview";
import { abschnitt } from "./studySection";

/**
 * „Erwähnungen im Vault“ — welche gewöhnliche Notiz diesen Vers zitiert.
 *
 * Eigene Datei, weil dieser Abschnitt mit dem Rest des Studienbereichs nichts
 * teilt: kein Entwurf, kein Bearbeitungszustand, keine Rückschreibpfade. Er
 * bekommt eine fertige Liste und zeichnet sie. Im `StudyPane` lag er zwischen
 * dem Notiz-Editor und den Medien und liess beide länger aussehen, als sie
 * sind.
 */
export class MentionList {
  constructor(
    private readonly app: App,
    /** Nimmt einen Ordner from der Erwähnungssuche aus. */
    private readonly excludeFolder: (folder: string) => Promise<void>,
  ) {}

  async draw(
    parent: HTMLElement,
    host: Component,
    erwaehnungen: MentionHit[],
  ): Promise<void> {
    const area = abschnitt(parent, "Erwähnungen im Vault", erwaehnungen.length);

    if (erwaehnungen.length === 0) {
      area.createDiv({
        cls: "bsc-study-hint",
        text: "Keine weiteren Notizen zitieren diesen Vers.",
      });
      return;
    }

    this.zeigeUebermacht(area, erwaehnungen);

    for (const treffer of erwaehnungen) {
      const card = area.createDiv({ cls: "bsc-card" });

      const header = card.createDiv({ cls: "bsc-card-head" });
      setIcon(header.createSpan({ cls: "bsc-card-icon" }), "file-text");
      const titel = header.createSpan({
        cls: "bsc-card-title is-clickable",
        text: treffer.file.basename,
        attr: { title: `${treffer.file.path} (Zeile ${treffer.mention.line} anspringen)` },
      });
      titel.onclick = (e: MouseEvent) => {
        e.stopPropagation();
        void oeffneBeiZeile(this.app, treffer.file, treffer.mention.line);
      };
      hoverVorschauFuer(this.app, titel, treffer.file.path, treffer.file.path, host);

      header.createSpan({
        cls: "bsc-verse-badge",
        text: `Z. ${treffer.mention.line}`,
        attr: { title: `Zeile ${treffer.mention.line}` },
      });

      const tab = header.createEl("button", {
        cls: "bsc-card-act",
        attr: { "aria-label": "In neuem Tab öffnen", title: "In neuem Tab öffnen" },
      });
      setIcon(tab, "external-link");
      tab.onclick = (e: MouseEvent) => {
        e.stopPropagation();
        void openNote(this.app, treffer.file);
      };

      await this.zeichneAuszug(card, host, treffer);
    }
  }

  /**
   * Auszug mit hervorgehobener Bibelstelle — als Markdown gerendert.
   *
   * Vorher standen hier fünf `createSpan`, und damit stand in der Karte, was
   * in der Datei steht: `![[1. Mose 1#1-3]]`, `**fett**`, `- ` am Zeilenanfang.
   * Die Notizkarten gehen längst durch `MarkdownRenderer`; hier fehlte es,
   * weil die Hervorhebung an Zeichenpositionen des Quelltextes hängt und die
   * das Rendern nicht überleben.
   *
   * Sie überleben es nicht — also geschieht die Hervorhebung auf beiden Seiten
   * des Renderns, je nach Form der Fundstelle:
   *
   *   Fliesstext  Die Markierung wandert *before* in den Quelltext. Eine
   *               Bibelstelle wie `1Mo 49:14` enthält nichts, was Markdown
   *               deuten könnte, ein `<span>` darum ist unschädlich.
   *   Wiki-Link   Umschlossen würde Obsidian ihn nicht mehr auflösen. Er wird
   *               *after* am fertigen `<a>` erkannt, über sein Ziel.
   *
   * Die Auslassungspunkte stehen als Klasse am Rahmen und nicht im Text: ein
   * „… “ vor einem Aufzählungsstrich oder einer Überschrift machte aus dem
   * Absatz etwas anderes.
   */
  private async zeichneAuszug(
    card: HTMLElement,
    host: Component,
    treffer: MentionHit,
  ): Promise<void> {
    const body = card.createDiv({ cls: "bsc-card-body markdown-rendered" });
    const { text, matchStart, matchEnd, truncatedBefore, truncatedAfter } = treffer.snippet;

    if (truncatedBefore) body.addClass("is-cut-before");
    if (truncatedAfter) body.addClass("is-cut-after");

    const target = linkZiel(treffer.mention.matchText);
    const source = target === null ? markiereFundstelle(text, matchStart, matchEnd) : text;

    await MarkdownRenderer.render(this.app, source, body, treffer.file.path, host);
    hoverVorschauImBereich(this.app, body, treffer.file.path, host);

    if (target !== null) this.hebeLinkHervor(body, target);
  }

  /**
   * Weist auf einen Ordner hin, der die Erwähnungen überdeckt — und bietet an,
   * ihn auszunehmen.
   *
   * Die Einstellung dafür gab es längst; sie ist ab Werk leer, und nichts sagte
   * dem Nutzer, dass es sie gibt. Nachgerechnet an einem echten Vault: from 9458
   * gefundenen Bibelstellen stammten 9356 aus einem einzigen OneNote-Import und
   * 102 aus dem laufenden Studium. Der Studienbereich zeigte 99 % Rauschen.
   *
   * Der Hinweis erscheint nur, wo tatsächlich etwas überdeckt ist — ein
   * Hinweis, der immer kommt, wird weggeklickt und hilft dann nicht mehr.
   */
  private zeigeUebermacht(area: HTMLElement, erwaehnungen: MentionHit[]): void {
    const treffer = ueberdeckenderOrdner(erwaehnungen.map((e) => e.file.path));
    if (!treffer) return;

    const box = area.createDiv({ cls: "bsc-study-uebermacht" });
    setIcon(box.createSpan({ cls: "bsc-card-icon" }), "filter");
    box.createSpan({
      text:
        `${treffer.davon} von ${treffer.total} Erwähnungen stehen in „${treffer.folder}“. ` +
        `Ein importiertes Archiv überdeckt das laufende Studium leicht.`,
    });

    const button = box.createEl("button", { cls: "bsc-chip" });
    button.createSpan({ text: `„${treffer.folder}“ ausnehmen` });
    button.onclick = () => {
      button.setAttribute("disabled", "true");
      void this.excludeFolder(treffer.folder);
    };
  }

  /**
   * Markiert den gerenderten Link, der die gesuchte Stelle nennt.
   *
   * Obsidian schreibt das Linkziel unverändert nach `data-href`; verglichen
   * wird also gegen genau das, was zwischen den Klammern stand. Steht dieselbe
   * Stelle im Absatz mehrmals, werden alle highlighted — das ist richtiger, als
   * eine davon zu erraten.
   */
  private hebeLinkHervor(body: HTMLElement, target: string): void {
    for (const link of Array.from(body.querySelectorAll?.("a") ?? [])) {
      const found = link.getAttribute("data-href") ?? link.getAttribute("href") ?? "";
      if (found.trim() === target) link.addClass("bsc-mention");
    }
  }
}
