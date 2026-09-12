import { App, Modal, Setting, TFile, setIcon } from "obsidian";
import type { Versstelle } from "../views/StudyMedia";
import type { MediaHit } from "../indexers/MediaIndexManager";

export type MediaDeleteAction = "unlink" | "delete";

/**
 * Modal zur Auswahl, wie ein verknüpftes Medium entfernt werden soll:
 * 1. Nur Verknüpfung aufheben (Datei bleibt im Vault erhalten)
 * 2. Verknüpfung aufheben & Datei in den Papierkorb verschieben
 */
export class MediaDeleteModal extends Modal {
  constructor(
    app: App,
    private readonly medium: MediaHit,
    private readonly target: Versstelle,
    private readonly title: string,
    private readonly onAction: (action: MediaDeleteAction) => Promise<void>,
  ) {
    super(app);
  }

  override onOpen(): void {
    const { contentEl, modalEl } = this;
    modalEl.addClass("bsc-media-delete-modal");
    contentEl.empty();

    const refText = `${this.target.book.shortName} ${this.target.chapter}:${this.target.verse}`;
    contentEl.createEl("h3", { cls: "bsc-confirm-title", text: "Medium entfernen" });

    const info = contentEl.createDiv({ cls: "bsc-media-delete-info" });
    info.createDiv({
      cls: "bsc-media-delete-desc",
      text: `Wie möchtest du „${this.title}“ von ${refText} entfernen?`,
    });

    const dateiVorhanden = this.medium.resolved instanceof TFile;

    const optGruppe = contentEl.createDiv({ cls: "bsc-media-delete-options" });

    // Option 1: Nur Verknüpfung aufheben
    const opt1 = optGruppe.createDiv({ cls: "bsc-media-delete-option" });
    const btn1 = opt1.createEl("button", {
      cls: "bsc-media-delete-btn mod-cta",
    });
    setIcon(btn1.createSpan({ cls: "bsc-btn-icon" }), "unlink");
    btn1.createSpan({ text: "Nur Verknüpfung aufheben" });

    opt1.createDiv({
      cls: "bsc-media-delete-hint",
      text: "Entfernt die Zuordnung zu diesem Vers. Die Datei bleibt im Vault erhalten.",
    });

    btn1.onclick = () => {
      this.close();
      void this.onAction("unlink");
    };

    // Option 2: Verknüpfung aufheben & Datei löschen (nur wenn Datei physisch existiert)
    if (dateiVorhanden) {
      const opt2 = optGruppe.createDiv({ cls: "bsc-media-delete-option" });
      const btn2 = opt2.createEl("button", {
        cls: "bsc-media-delete-btn mod-warning",
      });
      setIcon(btn2.createSpan({ cls: "bsc-btn-icon" }), "trash-2");
      btn2.createSpan({ text: "Verknüpfung aufheben & Datei löschen" });

      opt2.createDiv({
        cls: "bsc-media-delete-hint",
        text: "Entfernt die Zuordnung und verschiebt die Datei in den Obsidian-Papierkorb.",
      });

      btn2.onclick = () => {
        this.close();
        void this.onAction("delete");
      };
    }

    new Setting(contentEl).addButton((b) =>
      b.setButtonText("Abbrechen").onClick(() => this.close()),
    );
  }

  override onClose(): void {
    this.contentEl.empty();
  }
}
