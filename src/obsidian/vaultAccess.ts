import { App, TFile, TFolder, normalizePath as obsidianNormalizePath } from "obsidian";
import type { BibleBook } from "../core/types";
import { chapterPath, pathVariants } from "../core/pathResolver";

/**
 * Zugriff auf Vault-Dateien.
 *
 * Der einzige Grund, warum das eine eigene Datei ist: Obsidian vergleicht
 * Pfade als Zeichenketten. Unter macOS stehen Umlaute in Dateinamen als
 * zerlegte Form auf der Platte ("Ko" + kombinierendes Trema), unsere Pfade
 * dagegen zusammengesetzt. Ein direkter Vergleich träfe alle Bücher mit
 * Umlaut nicht — deshalb wird hier immer über beide Schreibweisen gesucht.
 */

/** Findet eine Datei, unabhängig von der Unicode-Schreibweise des Pfades. */
export function findFile(app: App, pfad: string): TFile | null {
  for (const variante of pathVariants(pfad)) {
    const datei = app.vault.getAbstractFileByPath(variante);
    if (datei instanceof TFile) return datei;
  }
  return null;
}

/** Kapiteldatei eines Buches. */
export function findChapterFile(
  app: App,
  book: BibleBook,
  chapter: number,
  bibleFolder: string,
): TFile | null {
  return findFile(app, chapterPath(book, chapter, bibleFolder));
}

/**
 * Liest ein Kapitel. Gibt `null` zurück, wenn die Datei fehlt — der Aufrufer
 * soll das dem Nutzer zeigen, statt mit einer Ausnahme abzubrechen.
 */
export async function readChapter(
  app: App,
  book: BibleBook,
  chapter: number,
  bibleFolder: string,
): Promise<string | null> {
  const datei = findChapterFile(app, book, chapter, bibleFolder);
  if (!datei) return null;
  // cachedRead ist für reines Anzeigen gedacht und schont die Platte.
  return app.vault.cachedRead(datei);
}

/**
 * Legt einen Ordner an, falls er fehlt.
 *
 * Stand zweimal fast gleich da — einmal für den Notizordner, einmal für den
 * Ordner des Medien-Index. Der Unterschied war nur, woher der Pfad kam, und
 * das entscheidet besser der Aufrufer.
 *
 * Liegt dort bereits eine Datei, wird geworfen statt sie zu überschreiben.
 */
export async function stelleOrdnerSicher(app: App, ordner: string): Promise<void> {
  const pfad = obsidianNormalizePath(ordner);
  if (!pfad) return;

  const vorhanden = app.vault.getAbstractFileByPath(pfad);
  if (vorhanden instanceof TFolder) return;
  if (vorhanden) throw new Error(`${pfad} ist eine Datei, kein Ordner.`);

  await app.vault.createFolder(pfad);
}
