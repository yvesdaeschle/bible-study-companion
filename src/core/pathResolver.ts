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
export function normalizePath(path: string): string {
  return path.normalize("NFC");
}

/**
 * Beide Unicode-Schreibweisen eines Pfades, ohne Dubletten.
 *
 * Gedacht für Adapter: erst NFC versuchen, dann NFD — je nachdem, wie
 * Obsidian den Eintrag indiziert hat.
 */
export function pathVariants(path: string): string[] {
  const nfc = path.normalize("NFC");
  const nfd = path.normalize("NFD");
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
 * bauten `${book.name} ${chapter}` weiterhin from Hand zusammen. Fünf Bücher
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
 * Wird gebraucht, um Bibeldateien from der Erwähnungssuche auszunehmen —
 * sonst zitiert sich jeder Vers selbst.
 */
export function isInsideBibleFolder(
  path: string,
  bibleFolder: string = DEFAULT_BIBLE_FOLDER,
): boolean {
  const basis = normalizePath(bibleFolder.replace(/\/+$/, ""));
  return normalizePath(path).startsWith(`${basis}/`);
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
export function isInsideExcludedFolder(path: string, ausgeschlossen: string[]): boolean {
  const target = normalizePath(path);
  for (const raw of ausgeschlossen) {
    const folder = normalizePath(raw.trim().replace(/^\/+/, "").replace(/\/+$/, ""));
    if (!folder) continue;
    if (target === folder || target.startsWith(`${folder}/`)) return true;
  }
  return false;
}

/**
 * Der oberste Ordner eines Pfades, oder `null` für eine Datei an der Wurzel.
 */
export function obersterOrdner(path: string): string | null {
  const parts = normalizePath(path).split("/");
  return parts.length > 1 && parts[0] !== "" ? parts[0] : null;
}

export interface Uebermacht {
  /** Der oberste Ordner, aus dem die Mehrheit stammt. */
  folder: string;
  /** Wie viele Fundstellen aus ihm kommen. */
  davon: number;
  /** Wie viele es insgesamt sind. */
  total: number;
}

/**
 * Überdeckt ein einzelner Ordner die Erwähnungen zu einem Vers?
 *
 * Die Einstellung „Ordner from der Erwähnungssuche ausnehmen" ist die, die man
 * in einem gewachsenen Vault zuerst braucht — und ab Werk ist sie leer.
 * Nachgerechnet an einem echten Vault: from 9458 gefundenen Bibelstellen
 * stammten 9356 aus einem einzigen OneNote-Import, 102 aus dem laufenden
 * Studium. Der Studienbereich zeigte also 99 % Rauschen, und nichts im
 * Programm sagte, dass es dafür einen Schalter gibt.
 *
 * Gemeldet wird erst ab `mindestens` Fundstellen und nur, wenn ein Ordner
 * mehr als `anteil` davon stellt: bei drei Erwähnungen aus zwei Ordnern ist
 * nichts überdeckt, und ein Hinweis, der immer kommt, wird weggeklickt.
 */
export function ueberdeckenderOrdner(
  pfade: string[],
  mindestens = 8,
  anteil = 0.6,
): Uebermacht | null {
  if (pfade.length < mindestens) return null;

  const gezaehlt = new Map<string, number>();
  for (const path of pfade) {
    const folder = obersterOrdner(path);
    if (folder) gezaehlt.set(folder, (gezaehlt.get(folder) ?? 0) + 1);
  }

  let bester: Uebermacht | null = null;
  for (const [folder, davon] of gezaehlt) {
    if (davon <= (bester?.davon ?? 0)) continue;
    bester = { folder, davon, total: pfade.length };
  }

  return bester && bester.davon > pfade.length * anteil ? bester : null;
}
