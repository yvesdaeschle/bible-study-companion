import { App, Notice, TFile, normalizePath as obsidianNormalizePath } from "obsidian";
import type { ScriptureRef } from "../core/types";
import type { BibleStudySettings } from "../core/settings";
import { uniqueNoteFileName, noteTemplate } from "../core/noteNaming";
import { pathVariants } from "../core/pathResolver";
import { ensureFolder } from "./vaultAccess";
import { translationLabel } from "../core/languageService";

/**
 * Anlegen und Öffnen from Versnotizen.
 *
 * Der Dateiname entsteht im Kern (noteNaming); hier geht es nur noch um
 * Ordner anlegen, schreiben und im Editor öffnen.
 */

/**
 * Legt eine Versnotiz an und öffnet sie.
 *
 * `highlight` ist der markierte Ausschnitt, sofern die Notiz aus einer
 * Markierung entsteht — er wandert ins Frontmatter und dient als Titel.
 * Ohne Markierung dient der Verstext als Titel.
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
  const dateiname = uniqueNoteFileName(
    ref,
    highlight ?? verseText,
    // Beide Unicode-Schreibweisen prüfen. Unter macOS steht ein Umlaut auf der
    // Platte zerlegt; ein Vergleich nur in NFC hielt „Sẹbulon …“ für frei,
    // `vault.create` scheiterte dann an der schon vorhandenen Datei, und die
    // Notiz entstand gar nicht.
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
    const file = await app.vault.create(`${folder}/${dateiname}`, content);
    await openNote(app, file);
    return file;
  } catch (error) {
    new Notice(`Notiz konnte nicht angelegt werden: ${String(error)}`);
    return null;
  }
}

/** Öffnet eine Notiz in einem Tab im Hauptbereich. */
export async function openNote(app: App, file: TFile): Promise<void> {
  const leaf = app.workspace.getLeaf("tab");
  await leaf.openFile(file);
}

/**
 * Öffnet eine Datei und setzt den Cursor auf eine bestimmte Zeile.
 *
 * Gedacht für „Zeile X anspringen“ auf einer Erwähnungskarte.
 */
export async function oeffneBeiZeile(app: App, file: TFile, line: number): Promise<void> {
  const leaf = app.workspace.getLeaf("tab");
  await leaf.openFile(file, { eState: { line: Math.max(0, line - 1) } });
}
