/**
 * Names a modal as a dialog for a screen reader: its title as the name, its
 * text as the description. Obsidian's modal carries no role; only the
 * shortcuts dialog had named itself (critique 5.12).
 */
let dialogCount = 0;

export function nameDialog(modalEl: HTMLElement, titleEl: HTMLElement, textEl?: HTMLElement): void {
  const id = `bsc-dialog-${++dialogCount}`;
  titleEl.setAttribute("id", `${id}-title`);
  modalEl.setAttribute("role", "dialog");
  modalEl.setAttribute("aria-modal", "true");
  modalEl.setAttribute("aria-labelledby", `${id}-title`);
  if (textEl) {
    textEl.setAttribute("id", `${id}-text`);
    modalEl.setAttribute("aria-describedby", `${id}-text`);
  }
}
