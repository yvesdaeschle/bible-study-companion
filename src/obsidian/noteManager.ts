import { App, Notice, TFile, TFolder, normalizePath as obsidianNormalizePath } from "obsidian";
import type { ScriptureRef } from "../core/types";
import type { BibleStudySettings } from "../core/settings";
import { uniqueNoteFileName, noteTemplate } from "../core/noteNaming";
import { pathVariants } from "../core/pathResolver";
import { translationLabel } from "../core/languageService";

/**
 * Anlegen und Öffnen von Versnotizen.
 *
 * Der Dateiname entsteht im Kern (noteNaming); hier geht es nur noch um
 * Ordner anlegen, schreiben und im Editor öffnen.
 */

/** Legt den Ordner an, falls er fehlt. */
async function stelleOrdnerSicher(app: App, ordner: string): Promise<void> {
  const pfad = obsidianNormalizePath(ordner);
  const vorhanden = app.vault.getAbstractFileByPath(pfad);
  if (vorhanden instanceof TFolder) return;
  if (vorhanden) throw new Error(`${pfad} ist eine Datei, kein Ordner.`);
  await app.vault.createFolder(pfad);
}

/**
 * Legt eine Versnotiz an und öffnet sie.
 *
 * `highlight` ist der markierte Ausschnitt, sofern die Notiz aus einer
 * Markierung entsteht — er wandert ins Frontmatter und dient als Titel.
 * Ohne Markierung dient der Verstext als Titel.
 */
export async function createVerseNote(
  app: App,
  einstellungen: BibleStudySettings,
  ref: ScriptureRef,
  verstext: string,
  highlight?: string,
): Promise<TFile | null> {
  try {
    await stelleOrdnerSicher(app, einstellungen.studyNotesFolder);
  } catch (fehler) {
    new Notice(String(fehler));
    return null;
  }

  const ordner = obsidianNormalizePath(einstellungen.studyNotesFolder);
  const dateiname = uniqueNoteFileName(
    ref,
    highlight ?? verstext,
    // Beide Unicode-Schreibweisen prüfen. Unter macOS steht ein Umlaut auf der
    // Platte zerlegt; ein Vergleich nur in NFC hielt „Sẹbulon …“ für frei,
    // `vault.create` scheiterte dann an der schon vorhandenen Datei, und die
    // Notiz entstand gar nicht.
    (name) =>
      pathVariants(`${ordner}/${name}`).some(
        (variante) => app.vault.getAbstractFileByPath(variante) !== null,
      ),
    einstellungen.noteTitleMaxLength,
  );

  const inhalt = noteTemplate(
    ref,
    verstext,
    translationLabel(einstellungen.language),
    highlight,
  );

  try {
    const datei = await app.vault.create(`${ordner}/${dateiname}`, inhalt);
    await oeffneNotiz(app, datei);
    return datei;
  } catch (fehler) {
    new Notice(`Notiz konnte nicht angelegt werden: ${String(fehler)}`);
    return null;
  }
}

/** Öffnet eine Notiz in einem Tab im Hauptbereich. */
export async function oeffneNotiz(app: App, datei: TFile): Promise<void> {
  const leaf = app.workspace.getLeaf("tab");
  await leaf.openFile(datei);
}

/**
 * Öffnet eine Datei und setzt den Cursor auf eine bestimmte Zeile.
 *
 * Gedacht für „Zeile X anspringen“ auf einer Erwähnungskarte.
 */
export async function oeffneBeiZeile(app: App, datei: TFile, zeile: number): Promise<void> {
  const leaf = app.workspace.getLeaf("tab");
  await leaf.openFile(datei, { eState: { line: Math.max(0, zeile - 1) } });
}
