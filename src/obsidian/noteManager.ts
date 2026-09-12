import { App, Notice, TFile, normalizePath as obsidianNormalizePath } from "obsidian";
import type { ScriptureRef } from "../core/types";
import type { BibleStudySettings } from "../core/settings";
import { uniqueNoteFileName, noteTemplate } from "../core/noteNaming";
import { pathVariants } from "../core/pathResolver";
import { ensureFolder } from "./vaultAccess";
import { translationLabel } from "../core/languageService";

/**
 * Creating and opening verse notes.
 *
 * The filename is produced in the core (noteNaming); all that is left here is
 * creating the folder, writing, and opening in the editor.
 */

/**
 * Creates a verse note and opens it.
 *
 * `highlight` is the highlighted excerpt, when the note comes from a highlight
 * — it goes into the frontmatter and serves as the title. Without a highlight
 * the verse text serves as the title.
 */
export async function createVerseNote(
  app: App,
  settings: BibleStudySettings,
  ref: ScriptureRef,
  verseText: string,
  highlight?: string,
): Promise<TFile | null> {
  try {
    await ensureFolder(app, settings.studyNotesFolder);
  } catch (error) {
    new Notice(String(error));
    return null;
  }

  const folder = obsidianNormalizePath(settings.studyNotesFolder);
  const fileName = uniqueNoteFileName(
    ref,
    highlight ?? verseText,
    // Check both Unicode spellings. On macOS an umlaut sits decomposed on
    // disk; a comparison in NFC alone considered „Sẹbulon …“ free,
    // `vault.create` then failed on the file that already existed, and the
    // note was never created.
    (name) =>
      pathVariants(`${folder}/${name}`).some(
        (variante) => app.vault.getAbstractFileByPath(variante) !== null,
      ),
    settings.noteTitleMaxLength,
  );

  const content = noteTemplate(
    ref,
    verseText,
    translationLabel(settings.language),
    highlight,
  );

  try {
    const file = await app.vault.create(`${folder}/${fileName}`, content);
    await openNote(app, file);
    return file;
  } catch (error) {
    new Notice(`Notiz konnte nicht angelegt werden: ${String(error)}`);
    return null;
  }
}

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
