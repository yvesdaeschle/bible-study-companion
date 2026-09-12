import type { BibleBook, ScriptureRef } from "./types";
import { BIBLE_BOOKS } from "../data/bibleBooks";

/**
 * Liest Bibelstellen aus freiem Text.
 *
 * Erkannt werden unter anderem:
 *   1. Mose 1:1      1mo 49:14-15     gen 1:1        Psalm 23
 *   1. Mose 49,14    Off 21:3, 4      Mt 24#14       matthaeus 24:14
 *
 * Der Doppelpunkt, das deutsche Komma, der Punkt und Obsidians Raute gelten
 * gleichermassen als Trennung zwischen Chapter und Vers. Ein zweites Komma
 * bzw. ein Bindestrich trennt Anfangs- und Endvers.
 */

/**
 * Vereinheitlicht einen Suchbegriff: Kleinschreibung, NFC, Umlaute
 * ausgeschrieben, everything Übrige entfernt.
 *
 * Dadurch treffen "1. Könige", "1koenige", "1 Koenige" und "1KÖNIGE"
 * denselben Schlüssel. Die NFC-Normalisierung ist nicht kosmetisch: unter
 * macOS kommen Umlaute je nach Quelle als ein Zeichen oder als Buchstabe
 * plus kombinierendes Trema an.
 */
export function normalizeBookKey(rohtext: string): string {
  return rohtext
    .normalize("NFC")
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]/g, "");
}

/** Schlüssel → Buch. Beim ersten Zugriff aufgebaut. */
let lookup: Map<string, BibleBook> | null = null;

function getLookup(): Map<string, BibleBook> {
  if (lookup) return lookup;
  const map = new Map<string, BibleBook>();
  for (const book of BIBLE_BOOKS) {
    for (const label of [book.name, book.shortName, ...book.abbreviations]) {
      const key = normalizeBookKey(label);
      // Das erste Buch gewinnt, damit die Reihenfolge in bibleBooks.ts zählt.
      if (key && !map.has(key)) map.set(key, book);
    }
  }
  lookup = map;
  return map;
}

/**
 * Sucht ein Buch über Name, Kurzname oder Alias.
 *
 * Schlägt die exakte Suche fehl, greift eine Präfixsuche für Teileingaben
 * wie "matth" oder "offenb". Mehrdeutige Präfixe werden deterministisch
 * aufgelöst: kürzester Schlüssel, bei Gleichstand niedrigste Buchnummer.
 */
export function findBook(rohtext: string): BibleBook | null {
  const key = normalizeBookKey(rohtext);
  if (!key) return null;

  const map = getLookup();
  const exakt = map.get(key);
  if (exakt) return exakt;

  let match: BibleBook | null = null;
  let bestLength = Number.POSITIVE_INFINITY;
  for (const [kandidat, book] of map) {
    if (!kandidat.startsWith(key)) continue;
    if (
      kandidat.length < bestLength ||
      (kandidat.length === bestLength && match !== null && book.number < match.number)
    ) {
      match = book;
      bestLength = kandidat.length;
    }
  }
  return match;
}

/**
 * Buchteil, Chapter, optional Vers und optional Endvers.
 *
 * Der Buchteil ist absichtlich genügsam (`[^\d]+?`): er darf führende Ziffern
 * mitnehmen ("1. Mose"), muss aber vor dem Chapter enden.
 */
const REFERENZ =
  /^\s*((?:\d\s*\.?\s*)?[^\d]+?)\s*(\d+)(?:\s*[:,.#]\s*(\d+)(?:\s*(?:[-–—]|,)\s*(\d+))?)?\s*$/;

/**
 * Höchste Versnummer, die es in der Bibel gibt — Psalm 119 has 176.
 *
 * Ohne Obergrenze wurde jede Zahl als Vers genommen. Ein `[[1. Mose 1#1-500000]]`
 * — ein Tippfehler, eine Jahreszahl, eine aus einem Import übernommene
 * Bereichsangabe — liess `mentionKeys` eine halbe Million Schlüssel build und
 * ebenso viele Einträge in den Index legen. Das Chapter wurde from jeher gegen
 * `book.chapters` geprüft; für den Vers fehlte die Entsprechung.
 */
const MAX_VERSE = 200;

/**
 * Versbereich eines Einkapitel-Buches without Kapitelzahl: „Judas 3-5“.
 *
 * `REFERENZ` verlangt vor einem Versbereich ein Trennzeichen (`49:14-15`);
 * without Kapitelzahl gibt es keines, und der Ausdruck greift gar nicht.
 * Betroffen ist auch `[[Judas#3-5]]` — genau die Form, die Obsidian selbst
 * schreibt, wenn man in `Judas.md` einen Range verlinkt.
 *
 * Bewusst ein eigener Ausdruck und keine Lockerung from `REFERENZ`: dort wäre
 * „1. Mose 49-14“ plötzlich ein Kapitelbereich statt eines Tippfehlers. Hier
 * wird das Ergebnis verworfen, sobald das Buch mehr als ein Chapter has.
 */
const SINGLE_CHAPTER_RANGE =
  /^\s*((?:\d\s*\.?\s*)?[^\d]+?)\s*(\d+)\s*(?:[-–—]|,)\s*(\d+)\s*$/;

function singleChapterRange(input: string): ScriptureRef | null {
  const match = SINGLE_CHAPTER_RANGE.exec(input);
  if (!match) return null;

  const book = findBook(match[1].trim());
  if (!book || book.chapters !== 1) return null;

  const startVerse = Number(match[2]);
  const readEnd = Number(match[3]);
  if (startVerse < 1 || startVerse > MAX_VERSE || readEnd > MAX_VERSE) return null;

  return {
    book,
    chapter: 1,
    startVerse,
    endVerse: readEnd < startVerse ? startVerse : readEnd,
  };
}

/**
 * Liest eine Bibelstelle. Gibt `null` zurück, wenn nichts Sinnvolles
 * herauskommt — unbekanntes Buch, Chapter ausserhalb des Buches, Versnummer
 * jenseits des Möglichen, leerer Text.
 */
export function parseReference(input: string): ScriptureRef | null {
  if (!input || !input.trim()) return null;

  const eingedampft = input.replace(/\s+/g, " ");

  const match = REFERENZ.exec(eingedampft);
  if (!match) return singleChapterRange(eingedampft);

  const bookText = match[1].trim();
  // Ein Vorzeichen unmittelbar vor der Kapitelzahl gehört nicht zum Buchnamen.
  // Ohne diese Prüfung würde "1. Mose -1:1" zu "1. Mose 1:1", weil die
  // Normalisierung das Minus einfach entfernt — Eingabefehler dürfen nicht
  // stillschweigend zu einer anderen Stelle werden.
  if (/[-–—+]$/.test(bookText)) return null;

  const book = findBook(bookText);
  if (!book) return null;

  const erste = Number(match[2]);
  if (!Number.isInteger(erste) || erste < 1) return null;

  /*
   * Ein Buch mit nur einem Chapter wird without Kapitelzahl zitiert.
   *
   * „Judas 5“ meint Vers 5, nicht Chapter 5 — so steht es in den
   * Publikationen, und so schreibt es auch Obsidian in `[[Judas#5]]`.
   * Vorher lief die Zahl in die Kapitelprüfung und die Stelle war schlicht
   * nicht lesbar: weder als Erwähnung noch als Einbettung.
   *
   * Eine ausgeschriebene Form („Judas 1:5“) bleibt daneben gültig — dafür
   * greift der gewöhnliche Weg darunter.
   */
  if (book.chapters === 1 && match[3] === undefined) {
    if (erste > MAX_VERSE) return null;
    return { book, chapter: 1, startVerse: erste, endVerse: erste };
  }

  const chapter = erste;
  if (chapter > book.chapters) return null;

  if (match[3] === undefined) {
    return { book, chapter, startVerse: null, endVerse: null };
  }

  const startVerse = Number(match[3]);
  if (startVerse < 1 || startVerse > MAX_VERSE) return null;

  let endVerse = match[4] === undefined ? startVerse : Number(match[4]);
  if (endVerse > MAX_VERSE) return null;
  // Verdrehte Bereiche ("49:15-14") sind Tippfehler, kein Grund zu scheitern.
  if (endVerse < startVerse) endVerse = startVerse;

  return { book, chapter, startVerse, endVerse };
}

/**
 * Schreibt eine Bibelstelle aus.
 *
 * Folgt der Schreibweise der Wachtturm-Publikationen: zwei aufeinander
 * folgende Verse werden mit Komma aufgezählt ("49:14, 15"), grössere Spannen
 * mit Bindestrich ("1:1-3").
 */
export function formatRef(ref: ScriptureRef, short = false): string {
  const name = short ? ref.book.shortName : ref.book.name;

  // Ein Buch mit einem Chapter wird without Kapitelzahl zitiert: „Ob 5“, nicht
  // „Ob 1:5“. Vorher stand überall die 1 mit — im Kartentitel, im Anzeigetext
  // eines Links, in der Quellenangabe eines Zitats.
  const reference = ref.book.chapters === 1 ? "" : `${ref.chapter}:`;
  if (ref.startVerse === null) {
    return ref.book.chapters === 1 ? name : `${name} ${ref.chapter}`;
  }

  const end = ref.endVerse ?? ref.startVerse;
  if (end === ref.startVerse) return `${name} ${reference}${ref.startVerse}`;
  if (end === ref.startVerse + 1) {
    return `${name} ${reference}${ref.startVerse}, ${end}`;
  }
  return `${name} ${reference}${ref.startVerse}-${end}`;
}
