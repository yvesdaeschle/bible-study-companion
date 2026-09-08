import type { BibleBook } from "./types";

/**
 * Übersetzt Bibelstellen in Vault-Pfade.
 *
 * Zwei Eigenheiten machen das kniffliger, als es aussieht:
 *
 * 1. Einkapitel-Bücher liegen im Vault als "<Buch>.md", nicht als
 *    "<Buch> 1.md". Betroffen sind Obadja, Philemon, 2. und 3. Johannes
 *    sowie Judas. Ohne Sonderfall sind diese fünf Bücher schlicht nicht
 *    auffindbar.
 *
 * 2. macOS legt Dateinamen in NFD ab — "Könige" steht dort als "Ko" plus
 *    kombinierendes Trema. Obsidian vergleicht Pfade als Zeichenketten,
 *    ein NFC-Pfad trifft also keinen NFD-Eintrag. Deshalb gibt es hier
 *    keine Stringgleichheit, sondern `normalizePath` und `pathVariants`.
 */

export const DEFAULT_BIBLE_FOLDER = "Resources/Bibel";

/** Vereinheitlicht einen Pfad für den Vergleich (NFC). */
export function normalizePath(pfad: string): string {
  return pfad.normalize("NFC");
}

/**
 * Beide Unicode-Schreibweisen eines Pfades, ohne Dubletten.
 *
 * Gedacht für Adapter: erst NFC versuchen, dann NFD — je nachdem, wie
 * Obsidian den Eintrag indiziert hat.
 */
export function pathVariants(pfad: string): string[] {
  const nfc = pfad.normalize("NFC");
  const nfd = pfad.normalize("NFD");
  return nfc === nfd ? [nfc] : [nfc, nfd];
}

/** Ordner eines Buches, z. B. "01 1. Mose". */
export function bookFolder(book: BibleBook): string {
  return book.folder;
}

/**
 * Dateiname eines Kapitels.
 *
 * Bücher mit nur einem Kapitel heissen im Vault wie das Buch selbst.
 */
export function chapterFileName(book: BibleBook, chapter: number): string {
  assertChapterInRange(book, chapter);
  return book.chapters === 1 ? `${book.name}.md` : `${book.name} ${chapter}.md`;
}

/**
 * Der Name, unter dem ein Wiki-Link die Kapiteldatei erreicht.
 *
 * Dasselbe wie `chapterFileName` ohne Endung — und aus demselben Grund nötig:
 * Ein Einkapitel-Buch liegt als `Obadja.md` im Vault, also muss ein Link
 * `[[Obadja#5]]` heissen und nicht `[[Obadja 1#5]]`.
 *
 * Diese Funktion ist der Grund, dass es überhaupt eine gibt: Der Sonderfall
 * war in `chapterFileName` behoben, aber `insertBuilders` und `noteNaming`
 * bauten `${book.name} ${chapter}` weiterhin von Hand zusammen. Fünf Bücher
 * bekamen dadurch Links, Einbettungsanker und Frontmatter-Verweise auf
 * Dateien, die es nicht gibt. Wer einen Anker braucht, holt ihn hier.
 *
 * Bewusst ohne Bereichsprüfung: ein Anker ist eine Zeichenkette, und eine
 * Ausnahme mitten im Zeichnen einer Karte wäre schlimmer als ein Link, der
 * ins Leere zeigt.
 */
export function chapterAnchor(book: BibleBook, chapter: number): string {
  return book.chapters === 1 ? book.name : `${book.name} ${chapter}`;
}

/** Vollständiger Vault-Pfad einer Kapiteldatei. */
export function chapterPath(
  book: BibleBook,
  chapter: number,
  bibleFolder: string = DEFAULT_BIBLE_FOLDER,
): string {
  const basis = bibleFolder.replace(/\/+$/, "");
  return normalizePath(`${basis}/${bookFolder(book)}/${chapterFileName(book, chapter)}`);
}

/** Pfad der Buchübersicht, z. B. "Resources/Bibel/01 1. Mose/1. Mose.md". */
export function bookOverviewPath(
  book: BibleBook,
  bibleFolder: string = DEFAULT_BIBLE_FOLDER,
): string {
  const basis = bibleFolder.replace(/\/+$/, "");
  return normalizePath(`${basis}/${bookFolder(book)}/${book.name}.md`);
}

/**
 * Prüft, ob ein Pfad innerhalb des Bibelordners liegt.
 *
 * Wird gebraucht, um Bibeldateien von der Erwähnungssuche auszunehmen —
 * sonst zitiert sich jeder Vers selbst.
 */
export function isInsideBibleFolder(
  pfad: string,
  bibleFolder: string = DEFAULT_BIBLE_FOLDER,
): boolean {
  const basis = normalizePath(bibleFolder.replace(/\/+$/, ""));
  return normalizePath(pfad).startsWith(`${basis}/`);
}

function assertChapterInRange(book: BibleBook, chapter: number): void {
  if (!Number.isInteger(chapter) || chapter < 1 || chapter > book.chapters) {
    throw new RangeError(
      `${book.name} hat ${book.chapters} Kapitel — Kapitel ${chapter} gibt es nicht.`,
    );
  }
}

/**
 * Liegt der Pfad in einem der ausgeschlossenen Ordner?
 *
 * Gedacht für die Erwähnungssuche. Ein importiertes Archiv kann den
 * Studienbereich sonst vollständig überdecken: aus 9477 gefundenen
 * Bibelstellen eines Vaults stammten 9192 aus einem einzigen OneNote-Import.
 *
 * Verglichen wird ordnerweise, nicht als blosser Zeichenkettenanfang —
 * "_Archiv" schliesst "_Archivierung" nicht mit ein. Ein leerer oder nur aus
 * Leerraum bestehender Eintrag wird übergangen, sonst fiele der ganze Vault
 * weg.
 */
export function isInsideExcludedFolder(pfad: string, ausgeschlossen: string[]): boolean {
  const ziel = normalizePath(pfad);
  for (const roh of ausgeschlossen) {
    const ordner = normalizePath(roh.trim().replace(/^\/+/, "").replace(/\/+$/, ""));
    if (!ordner) continue;
    if (ziel === ordner || ziel.startsWith(`${ordner}/`)) return true;
  }
  return false;
}
