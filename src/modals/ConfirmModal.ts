import { App, Modal, Setting } from "obsidian";

/**
 * Rückfrage vor einem Schritt, der etwas wegnimmt.
 *
 * Bewusst sparsam eingesetzt. Eine Rückfrage, die immer kommt, wird
 * weggeklickt, ohne gelesen zu werden — und schützt dann gar nichts mehr.
 * Deshalb steht sie nur dort, wo tatsächlich etwas verloren ginge, und der
 * Text sagt, *was* verloren geht, nicht bloss „Sind Sie sicher?“.
 */
export interface ConfirmFrage {
  title: string;
  text: string;
  /** Beschriftung des bestätigenden Knopfes, z. B. „Ersetzen“. */
  bestaetigen: string;
  /** Färbt den bestätigenden Knopf als Warnung ein. */
  gefaehrlich?: boolean;
}

export class ConfirmModal extends Modal {
  private bestaetigt = false;

  constructor(
    app: App,
    private readonly frage: ConfirmFrage,
    private readonly beiJa: () => void,
  ) {
    super(app);
  }

  override onOpen(): void {
    const { contentEl, modalEl } = this;
    modalEl.addClass("bsc-confirm-modal");
    contentEl.empty();

    contentEl.createEl("h3", { cls: "bsc-confirm-title", text: this.frage.title });
    contentEl.createDiv({ cls: "bsc-confirm-text", text: this.frage.text });

    new Setting(contentEl)
      .addButton((button) =>
        button.setButtonText("Abbrechen").onClick(() => this.close()),
      )
      .addButton((button) => {
        button.setButtonText(this.frage.bestaetigen).setCta();
        if (this.frage.gefaehrlich) button.setWarning();
        button.onClick(() => {
          this.bestaetigt = true;
          this.close();
        });
        // Wer die Rückfrage mit der Eingabetaste wegdrückt, soll den
        // bestätigenden Knopf treffen und nicht ins Leere.
        window.setTimeout(() => button.buttonEl.focus(), 0);
      });
  }

  override onClose(): void {
    this.contentEl.empty();
    // Erst nach dem Schliessen: sonst läge das Menü der nächsten Aktion
    // hinter einem Modal, das gerade noch verschwindet.
    if (this.bestaetigt) this.beiJa();
  }
}
