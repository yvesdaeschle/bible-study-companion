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
  private itemsCache: TFile[] | null = null;

  constructor(
    app: App,
    private readonly onSelect: (file: TFile) => void,
  ) {
    super(app);
    this.setPlaceholder("Bild, Audio oder PDF im Vault suchen …");
    this.limit = 50;
    // Scan once and reuse the result when the modal opens.
    this.itemsCache = this.loadItems();
    // Obsidian's „Keine Ergebnisse gefunden.“ left the reader without a way on
    // when the vault holds no media at all: the file has to arrive first.
    this.emptyStateText =
      this.itemsCache.length === 0
        ? "Im Vault liegt noch kein Bild, Audio oder PDF. Zieh die Datei in Obsidians Dateiliste (am iPad: „Teilen“ → Obsidian), dann erscheint sie hier."
        : "Keine passende Datei. Gesucht wird in Namen und Ordnern.";
  }

  override onOpen(): void {
    const baseOpen = (FuzzySuggestModal.prototype as unknown as { onOpen?: () => void }).onOpen;
    baseOpen?.call(this);
    this.modalEl?.setAttribute("role", "dialog");
    this.modalEl?.setAttribute("aria-modal", "true");
    this.modalEl?.setAttribute("aria-label", "Mediendatei auswählen");
  }

  override onClose(): void {
    this.itemsCache = null;
    const baseClose = (FuzzySuggestModal.prototype as unknown as { onClose?: () => void }).onClose;
    baseClose?.call(this);
  }

  private loadItems(): TFile[] {
    return this.app.vault
      .getFiles()
      .filter((file) => mediaKind(file.path) !== "other")
      .sort((a, b) => b.stat.mtime - a.stat.mtime);
  }

  override getItems(): TFile[] {
    if (!this.itemsCache) {
      this.itemsCache = this.loadItems();
    }
    return this.itemsCache;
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
