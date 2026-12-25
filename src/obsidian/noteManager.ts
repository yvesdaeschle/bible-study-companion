import type { App, TFile } from "obsidian";

/**
 * Opening notes from mention cards and passages.
 */

/** Opens a note in a tab in the main area. */
export async function openNote(app: App, file: TFile): Promise<void> {
  const leaf = app.workspace.getLeaf("tab");
  await leaf.openFile(file);
}

/**
 * Opens a file and puts the cursor on a particular line.
 *
 * Meant for „Zeile X anspringen“ on a mention card.
 */
export async function openAtLine(app: App, file: TFile, line: number): Promise<void> {
  const leaf = app.workspace.getLeaf("tab");
  await leaf.openFile(file, { eState: { line: Math.max(0, line - 1) } });
}
