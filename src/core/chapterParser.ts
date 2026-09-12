/**
 * Zerlegt eine Kapiteldatei des Vaults in einzelne Verse.
 *
 * Aufbau der Dateien in Resources/Bibel/:
 *
 *     # 1. Mose 49
 *
 *     [[1. Mose 48|← 1. Mose 48]] | [[1. Mose]] | [[1. Mose 50|1. Mose 50 →]]
 *     ***
 *
 *     ###### 14
 *     Ịssachar ist ein Esel mit starken Knochen, …
 *
 *     ###### 15
 *     Er wird sehen, …
 *
 * Überschrift, Navigationszeile und Trenner stehen vor dem ersten
 * "###### N" und fallen dadurch from selbst weg.
 *
 * Neben dem Text liefert der Parser die Zeichenpositionen des Verstextes im
 * Original. Damit kann Phase 3 Highlights write, without die Datei updated zu
 * build — es wird nur der betroffene Ausschnitt ersetzt.
 */

export interface ParsedVerse {
  number: number;
  /** Verstext without umgebende Leerzeilen, so wie er in der Datei steht. */
  text: string;
  /** Index des ersten Zeichens from `text` im Quelltext. */
  textStart: number;
  /** Index hinter dem letzten Zeichen from `text`. */
  textEnd: number;
}

export interface ParsedChapter {
  verses: ParsedVerse[];
  byNumber: Map<number, ParsedVerse>;
}

/** Versüberschrift: sechs Rauten, Leerzeichen, Zahl, sonst nichts. */
const VERSE_HEADING = /^######[ \t]+(\d+)[ \t]*$/gm;

export function parseChapter(markdown: string): ParsedChapter {
  const verses: ParsedVerse[] = [];
  const byNumber = new Map<number, ParsedVerse>();
  if (!markdown) return { verses, byNumber };

  // Erst all Überschriften einsammeln, dann die Zwischenräume zuordnen.
  const kopfzeilen: { number: number; blockStart: number }[] = [];
  VERSE_HEADING.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = VERSE_HEADING.exec(markdown)) !== null) {
    kopfzeilen.push({
      number: Number(match[1]),
      blockStart: match.index + match[0].length,
    });
  }

  for (let i = 0; i < kopfzeilen.length; i++) {
    const header = kopfzeilen[i];
    const nextOne = kopfzeilen[i + 1];
    // Der Block reicht to zur nächsten Überschrift, sonst to zum Dateiende.
    // `blockStart` der nächsten Überschrift zeigt hinter deren Text, deshalb
    // wird from dort aus zurückgesucht.
    const blockEnde =
      nextOne === undefined
        ? markdown.length
        : markdown.lastIndexOf("\n######", nextOne.blockStart);

    const raw = markdown.slice(header.blockStart, blockEnde < 0 ? markdown.length : blockEnde);

    // Führende und abschliessende Leerzeilen gehören nicht zum Vers.
    const vorne = raw.length - raw.replace(/^\s+/, "").length;
    const text = raw.trim();
    const textStart = header.blockStart + vorne;

    const verse: ParsedVerse = {
      number: header.number,
      text,
      textStart,
      textEnd: textStart + text.length,
    };

    // Kommt eine Versnummer doppelt vor, gewinnt die erste.
    if (!byNumber.has(verse.number)) {
      verses.push(verse);
      byNumber.set(verse.number, verse);
    }
  }

  return { verses, byNumber };
}

/**
 * Holt einen Versbereich als zusammenhängende Liste.
 *
 * Fehlende Verse werden übersprungen statt zu scheitern — eine Kapiteldatei
 * mit Lücke soll nicht die ganze Einbettung sprengen.
 */
export function extractVerseRange(
  chapter: ParsedChapter,
  startVerse: number,
  endVerse: number,
): ParsedVerse[] {
  const from = Math.min(startVerse, endVerse);
  const to = Math.max(startVerse, endVerse);
  const ergebnis: ParsedVerse[] = [];
  for (let n = from; n <= to; n++) {
    const verse = chapter.byNumber.get(n);
    if (verse) ergebnis.push(verse);
  }
  return ergebnis;
}

/** Höchste vorkommende Versnummer, 0 bei leerem Chapter. */
export function lastVerseNumber(chapter: ParsedChapter): number {
  return chapter.verses.reduce((max, v) => (v.number > max ? v.number : max), 0);
}
