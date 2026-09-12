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

/** Findet eine Datei, unabhängig from der Unicode-Schreibweise des Pfades. */
export function findFile(app: App, path: string): TFile | null {
  for (const variante of pathVariants(path)) {
    const file = app.vault.getAbstractFileByPath(variante);
    if (file instanceof TFile) return file;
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
  const file = findChapterFile(app, book, chapter, bibleFolder);
  if (!file) return null;
  // cachedRead ist für reines Anzeigen gedacht und schont die Platte.
  return app.vault.cachedRead(file);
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
export async function ensureFolder(app: App, folder: string): Promise<void> {
  const path = obsidianNormalizePath(folder);
  if (!path) return;

  const existing = app.vault.getAbstractFileByPath(path);
  if (existing instanceof TFolder) return;
  if (existing) throw new Error(`${path} ist eine Datei, kein Ordner.`);

  await app.vault.createFolder(path);
}
