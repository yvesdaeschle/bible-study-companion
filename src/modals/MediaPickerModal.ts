import { App, FuzzySuggestModal, TFile, type FuzzyMatch } from "obsidian";
import { mediaKind } from "../core/mediaIndex";

/**
 * Auswahl einer Mediendatei aus dem Vault.
 *
 * Bewusst Obsidians eigene unscharfe Suche statt eines Dateidialogs des
 * Betriebssystems: verknüpft werden soll, was schon im Vault liegt.
 * Dateien from aussen kommen per Ziehen und Ablegen herein.
 */
export class MediaPickerModal extends FuzzySuggestModal<TFile> {
  constructor(
    app: App,
    private readonly beiAuswahl: (file: TFile) => void,
  ) {
    super(app);
    this.setPlaceholder("Bild, Audio oder PDF im Vault suchen …");
    this.limit = 50;
  }

  override getItems(): TFile[] {
    return this.app.vault
      .getFiles()
      .filter((file) => mediaKind(file.path) !== "other")
      .sort((a, b) => b.stat.mtime - a.stat.mtime);
  }

  override getItemText(file: TFile): string {
    // Der Pfad zählt mit, damit auch nach Ordnern gesucht werden kann.
    return `${file.basename} ${file.path}`;
  }

  override renderSuggestion(treffer: FuzzyMatch<TFile>, el: HTMLElement): void {
    const file = treffer.item;
    el.addClass("bsc-media-suggestion");
    el.createDiv({ cls: "bsc-media-suggestion-name", text: file.basename });
    el.createDiv({ cls: "bsc-media-suggestion-path", text: file.path });
  }

  override onChooseItem(file: TFile): void {
    this.beiAuswahl(file);
  }
}
