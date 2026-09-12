import { App, FuzzySuggestModal, TFile, type FuzzyMatch } from "obsidian";
import { mediaKind } from "../core/mediaIndex";

/**
 * Picking a media file from the vault.
 *
 * Deliberately Obsidian's own fuzzy search rather than an operating-system
 * file dialog: what should be linked is what already lies in the vault. Files
 * from outside arrive by drag and drop.
 */
export class MediaPickerModal extends FuzzySuggestModal<TFile> {
  constructor(
    app: App,
    private readonly onSelect: (file: TFile) => void,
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
    // The path counts too, so folders can be searched for as well.
    return `${file.basename} ${file.path}`;
  }

  override renderSuggestion(match: FuzzyMatch<TFile>, el: HTMLElement): void {
    const file = match.item;
    el.addClass("bsc-media-suggestion");
    el.createDiv({ cls: "bsc-media-suggestion-name", text: file.basename });
    el.createDiv({ cls: "bsc-media-suggestion-path", text: file.path });
  }

  override onChooseItem(file: TFile): void {
    this.onSelect(file);
  }
}
