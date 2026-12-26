import { App, Modal, Setting } from "obsidian";
import { isImeComposing, markButtonDestructive, modalWindow, nameDialog, trapModalTab } from "../ui/dialog";

/**
 * A prompt before a step that takes something away.
 *
 * Used deliberately sparingly. A prompt that always fires gets clicked away
 * without being read — and then protects nothing at all. So it only stands
 * where something really would be lost, and the text says *what* is lost, not
 * merely „Sind Sie sicher?“.
 */
interface ConfirmPrompt {
  title: string;
  text: string;
  /** Label of the confirming button, e.g. „Ersetzen“. */
  confirmText: string;
  /** Colours the confirming button as a warning. */
  danger?: boolean;
}

export class ConfirmModal extends Modal {
  private confirmed = false;
  private focusTimer: number | null = null;
  private onTrapKeydown: ((event: KeyboardEvent) => void) | null = null;

  constructor(
    app: App,
    private readonly prompt: ConfirmPrompt,
    private readonly onYes: () => void,
    private readonly onCancel?: () => void,
  ) {
    super(app);
  }

  override onOpen(): void {
    const { contentEl, modalEl } = this;
    const win = modalWindow(modalEl);
    this.confirmed = false;
    modalEl.addClass("bsc-confirm-modal");
    contentEl.empty();

    const title = contentEl.createEl("h3", { cls: "bsc-confirm-title", text: this.prompt.title });
    const text = contentEl.createDiv({ cls: "bsc-confirm-text", text: this.prompt.text });
    nameDialog(modalEl, title, text);

    if (this.onTrapKeydown) modalEl.removeEventListener("keydown", this.onTrapKeydown);
    this.onTrapKeydown = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || isImeComposing(event)) return;
      trapModalTab(modalEl, event);
    };
    modalEl.addEventListener("keydown", this.onTrapKeydown);

    // Enter presses the focused button. Where the step deletes or discards,
    // that is „Abbrechen“ (E20): a reflexive Enter must not lose anything.
    // A harmless step keeps Enter on its action.
    const focusLater = (el: HTMLElement) => {
      if (this.focusTimer !== null) win.clearTimeout(this.focusTimer);
      this.focusTimer = win.setTimeout(() => {
        this.focusTimer = null;
        el.focus();
      }, 0);
    };
    new Setting(contentEl)
      .addButton((button) => {
        button.setButtonText("Abbrechen").onClick(() => this.close());
        if (this.prompt.danger) focusLater(button.buttonEl);
      })
      .addButton((button) => {
        button.setButtonText(this.prompt.confirmText).setCta();
        if (this.prompt.danger) markButtonDestructive(button);
        button.onClick(() => {
          this.confirmed = true;
          this.close();
        });
        if (!this.prompt.danger) focusLater(button.buttonEl);
      });
  }

  override onClose(): void {
    if (this.focusTimer !== null) {
      modalWindow(this.modalEl).clearTimeout(this.focusTimer);
      this.focusTimer = null;
    }
    if (this.onTrapKeydown) {
      this.modalEl.removeEventListener("keydown", this.onTrapKeydown);
      this.onTrapKeydown = null;
    }
    this.contentEl.empty();
    // Only after closing: otherwise the next action's menu would sit behind a
    // modal that is still disappearing.
    if (this.confirmed) {
      this.onYes();
    } else {
      this.onCancel?.();
    }
  }
}
