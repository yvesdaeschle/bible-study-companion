import { App, Modal, Setting } from "obsidian";

/**
 * A prompt before a step that takes something away.
 *
 * Used deliberately sparingly. A prompt that always fires gets clicked away
 * without being read — and then protects nothing at all. So it only stands
 * where something really would be lost, and the text says *what* is lost, not
 * merely „Sind Sie sicher?“.
 */
export interface ConfirmFrage {
  title: string;
  text: string;
  /** Label of the confirming button, e.g. „Ersetzen“. */
  confirmLabel: string;
  /** Colours the confirming button as a warning. */
  danger?: boolean;
}

export class ConfirmModal extends Modal {
  private confirmed = false;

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
        button.setButtonText(this.frage.confirmLabel).setCta();
        if (this.frage.danger) button.setWarning();
        button.onClick(() => {
          this.confirmed = true;
          this.close();
        });
        // Dismissing the prompt with Enter should hit the confirming button
        // and not nothing at all.
        window.setTimeout(() => button.buttonEl.focus(), 0);
      });
  }

  override onClose(): void {
    this.contentEl.empty();
    // Only after closing: otherwise the next action's menu would sit behind a
    // modal that is still disappearing.
    if (this.confirmed) this.beiJa();
  }
}
