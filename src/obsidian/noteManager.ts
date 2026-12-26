import type { App, TFile } from "obsidian";
import { failureNotice } from "../ui/failureNotice";

/**
 * Opening notes from mention cards and passages.
 */

/** Opens a note in a tab in the main area. */
export async function openNote(app: App, file: TFile): Promise<void> {
  const leaf = app.workspace.getLeaf("tab");
  try {
    await leaf.openFile(file, { active: true });
  } catch (error) {
    leaf.detach?.();
    failureNotice(`„${file.basename || file.path}“ konnte nicht geöffnet werden.`, error, "Prüfe, ob die Datei noch im Vault liegt.");
  }
}

/**
 * Opens a file and puts the cursor on a particular line.
 *
 * Meant for „Zeile X anspringen“ on a mention card.
 */
export async function openAtLine(app: App, file: TFile, line: number): Promise<void> {
  const leaf = app.workspace.getLeaf("tab");
  try {
    await leaf.openFile(file, { active: true, eState: { line: Math.max(0, line - 1) } });
  } catch (error) {
    leaf.detach?.();
    failureNotice(`„${file.basename || file.path}“ konnte nicht geöffnet werden.`, error, "Prüfe, ob die Datei noch im Vault liegt.");
  }
}
