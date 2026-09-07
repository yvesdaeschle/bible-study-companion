import type { BibleBook, BookCategory, HighlightColor, Testament } from "./types";
import { parseChapter } from "./chapterParser";
import { parse as parseHighlights, plain } from "./highlightCodec";

/**
 * Bereitet eine Kapiteldatei zum Anzeigen auf.
 *
 * Bewusst ohne DOM: die Ansicht bekommt fertige Daten und baut daraus nur
 * noch Elemente. Dadurch lässt sich prüfen, *was* angezeigt wird, ohne einen
 * Browser oder Obsidian zu starten.
 */

export interface VerseSegmentVM {
  text: string;
  /** Fehlt bei unmarkiertem Text. */
  color?: HighlightColor;
}

export interface VerseVM {
  number: number;
  /** Abwechselnd unmarkierte und markierte Stücke, in Lesereihenfolge. */
  segments: VerseSegmentVM[];
  /** Verstext ohne jede Auszeichnung — für Kopieren, Suche und Zitate. */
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

  const verses: VerseVM[] = geparst.verses.map((vers) => ({
    number: vers.number,
    segments: parseHighlights(vers.text).map((segment) =>
      segment.color === undefined
        ? { text: segment.text }
        : { text: segment.text, color: segment.color },
    ),
    plainText: plain(vers.text),
    textStart: vers.textStart,
    textEnd: vers.textEnd,
  }));

  return {
    book,
    chapter,
    title: `${book.name} ${chapter}`,
    testamentLabel: TESTAMENT_LABELS[book.testament],
    categoryLabel: CATEGORY_LABELS[book.category],
    verses,
  };
}
