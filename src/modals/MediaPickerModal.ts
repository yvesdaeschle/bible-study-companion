import { App, FuzzySuggestModal, TFile, type FuzzyMatch } from "obsidian";
import { mediaKind } from "../core/mediaIndex";

/**
 * Auswahl einer Mediendatei aus dem Vault.
 *
 * Bewusst Obsidians eigene unscharfe Suche statt eines Dateidialogs des
 * Betriebssystems: verknüpft werden soll, was schon im Vault liegt.
 * Dateien von aussen kommen per Ziehen und Ablegen herein.
 */
export class MediaPickerModal extends FuzzySuggestModal<TFile> {
  constructor(
    app: App,
    private readonly beiAuswahl: (datei: TFile) => void,
  ) {
    super(app);
    this.setPlaceholder("Bild, Audio oder PDF im Vault suchen …");
    this.limit = 50;
  }

  override getItems(): TFile[] {
    return this.app.vault
      .getFiles()
      .filter((datei) => mediaKind(datei.path) !== "other")
      .sort((a, b) => b.stat.mtime - a.stat.mtime);
  }

  override getItemText(datei: TFile): string {
    // Der Pfad zählt mit, damit auch nach Ordnern gesucht werden kann.
    return `${datei.basename} ${datei.path}`;
  }

  override renderSuggestion(treffer: FuzzyMatch<TFile>, el: HTMLElement): void {
    const datei = treffer.item;
    el.addClass("bsc-media-suggestion");
    el.createDiv({ cls: "bsc-media-suggestion-name", text: datei.basename });
    el.createDiv({ cls: "bsc-media-suggestion-path", text: datei.path });
  }

  override onChooseItem(datei: TFile): void {
    this.beiAuswahl(datei);
  }
}
