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
 * gleichermassen als Trennung zwischen Kapitel und Vers. Ein zweites Komma
 * bzw. ein Bindestrich trennt Anfangs- und Endvers.
 */

/**
 * Vereinheitlicht einen Suchbegriff: Kleinschreibung, NFC, Umlaute
 * ausgeschrieben, alles Übrige entfernt.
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
  for (const buch of BIBLE_BOOKS) {
    for (const bezeichnung of [buch.name, buch.shortName, ...buch.abbreviations]) {
      const key = normalizeBookKey(bezeichnung);
      // Das erste Buch gewinnt, damit die Reihenfolge in bibleBooks.ts zählt.
      if (key && !map.has(key)) map.set(key, buch);
    }
  }
  lookup = map;
  return map;
}

/** Nur für Tests: erzwingt den Neuaufbau nach Änderungen an den Daten. */
export function resetBookLookup(): void {
  lookup = null;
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

  let treffer: BibleBook | null = null;
  let besteLaenge = Number.POSITIVE_INFINITY;
  for (const [kandidat, buch] of map) {
    if (!kandidat.startsWith(key)) continue;
    if (
      kandidat.length < besteLaenge ||
      (kandidat.length === besteLaenge && treffer !== null && buch.number < treffer.number)
    ) {
      treffer = buch;
      besteLaenge = kandidat.length;
    }
  }
  return treffer;
}

/**
 * Buchteil, Kapitel, optional Vers und optional Endvers.
 *
 * Der Buchteil ist absichtlich genügsam (`[^\d]+?`): er darf führende Ziffern
 * mitnehmen ("1. Mose"), muss aber vor dem Kapitel enden.
 */
const REFERENZ =
  /^\s*((?:\d\s*\.?\s*)?[^\d]+?)\s*(\d+)(?:\s*[:,.#]\s*(\d+)(?:\s*(?:[-–—]|,)\s*(\d+))?)?\s*$/;

/**
 * Höchste Versnummer, die es in der Bibel gibt — Psalm 119 hat 176.
 *
 * Ohne Obergrenze wurde jede Zahl als Vers genommen. Ein `[[1. Mose 1#1-500000]]`
 * — ein Tippfehler, eine Jahreszahl, eine aus einem Import übernommene
 * Bereichsangabe — liess `mentionKeys` eine halbe Million Schlüssel bauen und
 * ebenso viele Einträge in den Index legen. Das Kapitel wurde von jeher gegen
 * `book.chapters` geprüft; für den Vers fehlte die Entsprechung.
 */
const MAX_VERS = 200;

/**
 * Versbereich eines Einkapitel-Buches ohne Kapitelzahl: „Judas 3-5“.
 *
 * `REFERENZ` verlangt vor einem Versbereich ein Trennzeichen (`49:14-15`);
 * ohne Kapitelzahl gibt es keines, und der Ausdruck greift gar nicht.
 * Betroffen ist auch `[[Judas#3-5]]` — genau die Form, die Obsidian selbst
 * schreibt, wenn man in `Judas.md` einen Bereich verlinkt.
 *
 * Bewusst ein eigener Ausdruck und keine Lockerung von `REFERENZ`: dort wäre
 * „1. Mose 49-14“ plötzlich ein Kapitelbereich statt eines Tippfehlers. Hier
 * wird das Ergebnis verworfen, sobald das Buch mehr als ein Kapitel hat.
 */
const EINKAPITEL_BEREICH =
  /^\s*((?:\d\s*\.?\s*)?[^\d]+?)\s*(\d+)\s*(?:[-–—]|,)\s*(\d+)\s*$/;

function einkapitelBereich(eingabe: string): ScriptureRef | null {
  const treffer = EINKAPITEL_BEREICH.exec(eingabe);
  if (!treffer) return null;

  const book = findBook(treffer[1].trim());
  if (!book || book.chapters !== 1) return null;

  const startVerse = Number(treffer[2]);
  const gelesenesEnde = Number(treffer[3]);
  if (startVerse < 1 || startVerse > MAX_VERS || gelesenesEnde > MAX_VERS) return null;

  return {
    book,
    chapter: 1,
    startVerse,
    endVerse: gelesenesEnde < startVerse ? startVerse : gelesenesEnde,
  };
}

/**
 * Liest eine Bibelstelle. Gibt `null` zurück, wenn nichts Sinnvolles
 * herauskommt — unbekanntes Buch, Kapitel ausserhalb des Buches, Versnummer
 * jenseits des Möglichen, leerer Text.
 */
export function parseReference(eingabe: string): ScriptureRef | null {
  if (!eingabe || !eingabe.trim()) return null;

  const eingedampft = eingabe.replace(/\s+/g, " ");

  const treffer = REFERENZ.exec(eingedampft);
  if (!treffer) return einkapitelBereich(eingedampft);

  const buchtext = treffer[1].trim();
  // Ein Vorzeichen unmittelbar vor der Kapitelzahl gehört nicht zum Buchnamen.
  // Ohne diese Prüfung würde "1. Mose -1:1" zu "1. Mose 1:1", weil die
  // Normalisierung das Minus einfach entfernt — Eingabefehler dürfen nicht
  // stillschweigend zu einer anderen Stelle werden.
  if (/[-–—+]$/.test(buchtext)) return null;

  const book = findBook(buchtext);
  if (!book) return null;

  const erste = Number(treffer[2]);
  if (!Number.isInteger(erste) || erste < 1) return null;

  /*
   * Ein Buch mit nur einem Kapitel wird ohne Kapitelzahl zitiert.
   *
   * „Judas 5“ meint Vers 5, nicht Kapitel 5 — so steht es in den
   * Publikationen, und so schreibt es auch Obsidian in `[[Judas#5]]`.
   * Vorher lief die Zahl in die Kapitelprüfung und die Stelle war schlicht
   * nicht lesbar: weder als Erwähnung noch als Einbettung.
   *
   * Eine ausgeschriebene Form („Judas 1:5“) bleibt daneben gültig — dafür
   * greift der gewöhnliche Weg darunter.
   */
  if (book.chapters === 1 && treffer[3] === undefined) {
    if (erste > MAX_VERS) return null;
    return { book, chapter: 1, startVerse: erste, endVerse: erste };
  }

  const chapter = erste;
  if (chapter > book.chapters) return null;

  if (treffer[3] === undefined) {
    return { book, chapter, startVerse: null, endVerse: null };
  }

  const startVerse = Number(treffer[3]);
  if (startVerse < 1 || startVerse > MAX_VERS) return null;

  let endVerse = treffer[4] === undefined ? startVerse : Number(treffer[4]);
  if (endVerse > MAX_VERS) return null;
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
export function formatRef(ref: ScriptureRef, kurz = false): string {
  const name = kurz ? ref.book.shortName : ref.book.name;

  // Ein Buch mit einem Kapitel wird ohne Kapitelzahl zitiert: „Ob 5“, nicht
  // „Ob 1:5“. Vorher stand überall die 1 mit — im Kartentitel, im Anzeigetext
  // eines Links, in der Quellenangabe eines Zitats.
  const stelle = ref.book.chapters === 1 ? "" : `${ref.chapter}:`;
  if (ref.startVerse === null) {
    return ref.book.chapters === 1 ? name : `${name} ${ref.chapter}`;
  }

  const ende = ref.endVerse ?? ref.startVerse;
  if (ende === ref.startVerse) return `${name} ${stelle}${ref.startVerse}`;
  if (ende === ref.startVerse + 1) {
    return `${name} ${stelle}${ref.startVerse}, ${ende}`;
  }
  return `${name} ${stelle}${ref.startVerse}-${ende}`;
}
