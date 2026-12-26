import { App, Modal, Setting, TFile, setIcon } from "obsidian";
import { isImeComposing, modalWindow, nameDialog, trapModalTab } from "../ui/dialog";
import { failureNotice } from "../ui/failureNotice";
import type { VerseRef } from "../views/StudyMedia";
import type { MediaHit } from "../indexers/MediaIndexManager";

export type MediaDeleteAction = "unlink" | "delete";

/**
 * Modal for choosing how a linked medium should be removed:
 * 1. Unlink only (the file stays in the vault)
 * 2. Unlink and delete the file (where it goes is Obsidian's setting)
 */
export class MediaDeleteModal extends Modal {
  private handled = false;
  private focusTimer: number | null = null;
  private onTrapKeydown: ((event: KeyboardEvent) => void) | null = null;

  constructor(
    app: App,
    private readonly medium: MediaHit,
    private readonly target: VerseRef,
    private readonly title: string,
    private readonly onAction: (action: MediaDeleteAction) => Promise<void>,
    /** Other verses the file is linked to; their entries stay when it is deleted. */
    private readonly otherVerses: string[] = [],
  ) {
    super(app);
  }

  override onOpen(): void {
    const { contentEl, modalEl } = this;
    const win = modalWindow(modalEl);
    this.handled = false;
    modalEl.addClass("bsc-media-delete-modal");
    contentEl.empty();

    if (this.onTrapKeydown) modalEl.removeEventListener("keydown", this.onTrapKeydown);
    this.onTrapKeydown = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || isImeComposing(event)) return;
      trapModalTab(modalEl, event);
    };
    modalEl.addEventListener("keydown", this.onTrapKeydown);

    const refText = `${this.target.book.shortName} ${this.target.chapter}:${this.target.verse}`;
    const title = contentEl.createEl("h3", { cls: "bsc-confirm-title", text: "Medium entfernen" });

    const info = contentEl.createDiv({ cls: "bsc-media-delete-info" });
    const desc = info.createDiv({
      cls: "bsc-media-delete-desc",
      text: `Wie möchtest du „${this.title}“ von ${refText} entfernen?`,
    });
    nameDialog(modalEl, title, desc);

    const fileExists = this.medium.resolved instanceof TFile;

    const options = contentEl.createDiv({ cls: "bsc-media-delete-options" });

    // Option 1: Nur Verknüpfung aufheben
    const unlinkOption = options.createDiv({ cls: "bsc-media-delete-option" });
    const unlinkButton = unlinkOption.createEl("button", {
      cls: "bsc-media-delete-btn mod-cta",
    });
    setIcon(unlinkButton.createSpan({ cls: "bsc-btn-icon" }), "unlink");
    unlinkButton.createSpan({ text: "Nur Verknüpfung aufheben" });

    unlinkOption.createDiv({
      cls: "bsc-media-delete-hint",
      text: "Entfernt die Zuordnung zu diesem Vers. Die Datei bleibt im Vault erhalten.",
    });

    unlinkButton.onclick = () => this.runAction("unlink");
    // The safe choice has the focus, so Enter never reaches „Datei löschen“.
    if (this.focusTimer !== null) win.clearTimeout(this.focusTimer);
    this.focusTimer = win.setTimeout(() => {
      this.focusTimer = null;
      unlinkButton.focus();
    }, 0);

    // Option 2: unlink and delete the file (only when the file really exists)
    if (fileExists) {
      const deleteOption = options.createDiv({ cls: "bsc-media-delete-option" });
      const deleteButton = deleteOption.createEl("button", {
        cls: "bsc-media-delete-btn mod-warning",
      });
      setIcon(deleteButton.createSpan({ cls: "bsc-btn-icon" }), "trash-2");
      deleteButton.createSpan({ text: "Verknüpfung aufheben und Datei löschen" });

      deleteOption.createDiv({
        cls: "bsc-media-delete-hint",
        text: "Entfernt die Zuordnung und löscht die Datei — wohin sie kommt, bestimmt Obsidians Einstellung „Gelöschte Dateien“.",
      });
      if (this.otherVerses.length > 0) {
        const shown = this.otherVerses.slice(0, 5).join(", ");
        const more = this.otherVerses.length > 5 ? ` und ${this.otherVerses.length - 5} weiteren` : "";
        deleteOption.createDiv({
          cls: "bsc-modal-warning",
          text: `Die Datei hängt auch an ${shown}${more}. Dort bleibt nur der Eintrag ohne Datei stehen.`,
        });
      }

      deleteButton.onclick = () => this.runAction("delete");
    }

    new Setting(contentEl).addButton((b) =>
      b.setButtonText("Abbrechen").onClick(() => this.close()),
    );
  }

  private runAction(action: MediaDeleteAction): void {
    if (this.handled) return;
    this.handled = true;
    this.close();
    const handleError = (error: unknown) => {
      console.error("[Bible Study Companion] Medien-Aktion fehlgeschlagen:", error);
      failureNotice(
        action === "delete"
          ? "Das Medium konnte nicht gelöscht werden."
          : "Die Verknüpfung konnte nicht aufgehoben werden.",
        error,
        "Versuche es erneut.",
      );
    };
    try {
      void Promise.resolve(this.onAction(action)).catch(handleError);
    } catch (error) {
      handleError(error);
    }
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
  }
}
