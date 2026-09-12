import type { BibleBook, BookCategory, HighlightColor, Testament } from "./types";
import { parseChapter } from "./chapterParser";
import { parse as parseHighlights, plain } from "./highlightCodec";

/**
 * Bereitet eine Kapiteldatei zum Anzeigen auf.
 *
 * Bewusst without DOM: die Ansicht bekommt fertige Daten und baut daraus nur
 * noch Elemente. Dadurch lässt sich prüfen, *was* displayed wird, without einen
 * Browser oder Obsidian zu starten.
 */

export interface VerseSegmentVM {
  text: string;
  /** Fehlt bei unmarkiertem Text. */
  color?: HighlightColor;
  /** Anfang im Klartext des Verses — Grundlage für Auswahl und Markierung. */
  plainStart: number;
  /** Ende im Klartext des Verses (ausschliesslich). */
  plainEnd: number;
  /** Laufende Nummer unter den Highlights des Verses, sonst -1. */
  highlightIndex: number;
}

export interface VerseVM {
  number: number;
  /** Abwechselnd unmarkierte und markierte Stücke, in Lesereihenfolge. */
  segments: VerseSegmentVM[];
  /** Verstext without jede Auszeichnung — für Kopieren, Suche und Zitate. */
  plainText: string;
  /** Position im Quelltext, damit Phase 3 gezielt zurückschreiben kann. */
  textStart: number;
  textEnd: number;
}

export interface ChapterViewModel {
  book: BibleBook;
  chapter: number;
  /** Überschrift der Ansicht, z. B. "1. Mose 49". */
  title: string;
  testamentLabel: string;
  categoryLabel: string;
  verses: VerseVM[];
}

export const TESTAMENT_LABELS: Record<Testament, string> = {
  OT: "Hebräisch-Aramäische Schriften",
  NT: "Christliche Griechische Schriften",
};

export const CATEGORY_LABELS: Record<BookCategory, string> = {
  pentateuch: "Pentateuch",
  historical: "Geschichtsbücher",
  poetic: "Poetische Bücher",
  prophetic: "Prophetische Bücher",
  gospels: "Evangelien",
  acts: "Apostelgeschichte",
  letters: "Briefe",
  revelation: "Offenbarung",
};

export function buildChapterViewModel(
  book: BibleBook,
  chapter: number,
  markdown: string,
): ChapterViewModel {
  const geparst = parseChapter(markdown);

  const verses: VerseVM[] = geparst.verses.map((verse) => {
    let position = 0;
    let highlights = 0;
    const segments: VerseSegmentVM[] = parseHighlights(verse.text).map((segment) => {
      const start = position;
      position += segment.text.length;
      return {
        text: segment.text,
        ...(segment.color === undefined ? {} : { color: segment.color }),
        plainStart: start,
        plainEnd: position,
        highlightIndex: segment.color ? highlights++ : -1,
      };
    });

    return {
      number: verse.number,
      segments,
      plainText: plain(verse.text),
      textStart: verse.textStart,
      textEnd: verse.textEnd,
    };
  });

  return {
    book,
    chapter,
    title: `${book.name} ${chapter}`,
    testamentLabel: TESTAMENT_LABELS[book.testament],
    categoryLabel: CATEGORY_LABELS[book.category],
    verses,
  };
}
