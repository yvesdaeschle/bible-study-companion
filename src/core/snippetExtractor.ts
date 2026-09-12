/**
 * Schneidet den Absatz um eine Fundstelle heraus.
 *
 * Die Karte im Studienbereich soll zeigen, *worum es an der Stelle geht* —
 * nicht den Dateianfang und nicht die YAML-Eigenschaften. Deshalb wird vom
 * Fundort aus nach vorne und hinten to zur nächsten Leerzeile gesucht.
 */

export interface Snippet {
  /** Der Absatz, ggf. gekürzt. */
  text: string;
  /** Position der Bibelstelle innerhalb from `text`. */
  matchStart: number;
  matchEnd: number;
  /** Wurde vorne oder hinten etwas abgeschnitten? */
  truncatedBefore: boolean;
  truncatedAfter: boolean;
}

export const DEFAULT_SNIPPET_LENGTH = 260;

/*
 * Absatzgrenzen, in beiden Zeilenende-Schreibweisen — und in einem Durchgang.
 *
 * Eine Suche nach `\n\n` allein greift in einer Datei mit CRLF nie: dort steht
 * zwischen zwei Absätzen `\r\n\r\n`. Also müssen beide Formen erkannt werden.
 *
 * Was hier stand, suchte deshalb *beide* Zeichenketten und nahm die nähere.
 * Der Haken: in einer Datei mit LF-Zeilenenden — also in jeder gewöhnlichen —
 * kommt `\r\n\r\n` nirgends vor, und `lastIndexOf`/`indexOf` durchsuchen dann
 * die ganze Datei, einmal rückwärts und einmal vorwärts. Je Fundstelle. Der
 * Aufwand war damit quadratisch in der Dateigrösse, und zwar an genau der
 * Stelle, an der `findMentions` ihn eine Schicht tiefer schon losgeworden war:
 *
 *     4 MB, 27 027 Fundstellen — mit den beiden Suchen  31 833 ms
 *                                ohne sie                    2 ms
 *
 * Beim Start und nach jedem Speichern derselben Datei erneut, und `indexFileInto`
 * gibt innerhalb einer Datei nicht nach.
 *
 * Stattdessen wird from der Fundstelle aus Zeichen für Zeichen gelaufen und beim
 * ersten Absatzumbruch angehalten. Das kostet einen Absatz, nicht eine Datei —
 * und erkennt beide Schreibweisen unterwegs, ohne before wissen zu müssen,
 * welche vorliegt.
 */

const LF = 10;
const CR = 13;

/**
 * Anfang des Absatzes, in dem `offset` liegt.
 *
 * Gesucht wird das letzte Zeilenende bei oder vor `offset`, dem eine clear
 * Zeile vorausgeht: `\n\n` (LF) oder `\r\n\r\n` (CRLF).
 */
function absatzAnfang(text: string, offset: number): number {
  for (let i = Math.min(offset, text.length - 1); i > 0; i--) {
    if (text.charCodeAt(i) !== LF) continue;
    let j = i - 1;
    if (j >= 0 && text.charCodeAt(j) === CR) j--;
    if (j >= 0 && text.charCodeAt(j) === LF) return i + 1;
  }
  return 0;
}

/** Ende des Absatzes, in dem `offset` liegt — sonst das Dateiende. */
function absatzEnde(text: string, offset: number): number {
  for (let i = Math.max(0, offset); i < text.length; i++) {
    const zeichen = text.charCodeAt(i);
    if (zeichen === LF && text.charCodeAt(i + 1) === LF) return i;
    if (
      zeichen === CR &&
      text.charCodeAt(i + 1) === LF &&
      text.charCodeAt(i + 2) === CR &&
      text.charCodeAt(i + 3) === LF
    ) {
      return i;
    }
  }
  return text.length;
}

/** Länge des YAML-Frontmatters am Dateianfang, sonst 0. */
export function frontmatterLength(text: string): number {
  if (!text.startsWith("---")) return 0;
  const end = text.indexOf("\n---", 3);
  if (end < 0) return 0;
  const nachTrenner = text.indexOf("\n", end + 1);
  return nachTrenner < 0 ? text.length : nachTrenner + 1;
}

/**
 * Holt den Absatz um `offset` herum.
 *
 * Ist der Absatz länger als `maxLength`, wird um die Fundstelle herum
 * beschnitten — die Bibelstelle bleibt also immer sichtbar.
 */
export function extractSnippet(
  text: string,
  offset: number,
  matchLength: number,
  maxLength = DEFAULT_SNIPPET_LENGTH,
): Snippet {
  const beginnDesInhalts = frontmatterLength(text);
  const sicherOffset = Math.max(beginnDesInhalts, Math.min(offset, text.length));

  /*
   * Liegt die Fundstelle in der Frontmatter, wird der Offset nach vorn
   * geschoben — der Auszug zeigt dann den ersten Absatz des Rumpfes, in dem
   * die Bibelstelle gar nicht vorkommt. Die Positionen wären damit gelogen
   * und der Studienbereich hübe die ersten Zeichen from irgendetwas anderem
   * hervor. Lieber den Absatz zeigen und nichts hervorheben.
   */
  const inDerFrontmatter = offset < beginnDesInhalts;

  // Absatzgrenzen: Leerzeile davor und danach.
  let absatzVon = absatzAnfang(text, sicherOffset);
  if (absatzVon < beginnDesInhalts) absatzVon = beginnDesInhalts;

  const absatzBis = absatzEnde(text, sicherOffset);

  let from = absatzVon;
  let to = absatzBis;
  let vorneGekuerzt = false;
  let hintenGekuerzt = false;

  if (to - from > maxLength) {
    // Um die Fundstelle herum beschneiden, statt stumpf vorne zu kappen.
    const spielraum = Math.max(0, Math.floor((maxLength - matchLength) / 2));
    const neuerAnfang = Math.max(from, sicherOffset - spielraum);
    const neuesEnde = Math.min(to, neuerAnfang + maxLength);

    if (neuerAnfang > from) {
      // An der Wortgrenze ansetzen, nicht mitten im Wort.
      const luecke = text.indexOf(" ", neuerAnfang);
      from = luecke >= 0 && luecke < sicherOffset ? luecke + 1 : neuerAnfang;
      vorneGekuerzt = true;
    }
    if (neuesEnde < to) {
      const luecke = text.lastIndexOf(" ", neuesEnde);
      to = luecke > sicherOffset + matchLength ? luecke : neuesEnde;
      hintenGekuerzt = true;
    }
  }

  const raw = text.slice(from, to);
  const vorneAbgeschnitten = raw.length - raw.replace(/^\s+/, "").length;
  const excerpt = raw.trim();

  const matchStart = sicherOffset - from - vorneAbgeschnitten;

  if (inDerFrontmatter) {
    return {
      text: excerpt,
      matchStart: 0,
      matchEnd: 0,
      truncatedBefore: vorneGekuerzt,
      truncatedAfter: hintenGekuerzt,
    };
  }

  return {
    text: excerpt,
    matchStart: Math.max(0, Math.min(matchStart, excerpt.length)),
    matchEnd: Math.max(0, Math.min(matchStart + matchLength, excerpt.length)),
    truncatedBefore: vorneGekuerzt,
    truncatedAfter: hintenGekuerzt,
  };
}

/**
 * Umschliesst die Fundstelle im Auszug mit einem Markierungselement.
 *
 * Der Auszug wird im Studienbereich als Markdown gerendert — before stand er
 * dort als Rohtext, und `![[1. Mose 1#1-3]]`, `**fett**` und Aufzählungsstriche
 * waren wörtlich zu lesen. Die Hervorhebung der Fundstelle war der Grund
 * dafür: sie hing an Zeichenpositionen im Quelltext, und die überleben das
 * Rendern nicht.
 *
 * Deshalb wandert die Markierung *vor* dem Rendern in den Quelltext. Das geht
 * nur für Fundstellen im Fliesstext (`1Mo 49:14`) — dort steht nichts, was
 * Markdown deuten könnte. Ein Wiki-Link darf so nicht umschlossen werden, sonst
 * löst Obsidian ihn nicht mehr auf; der wird nach dem Rendern am fertigen
 * Element erkannt (siehe `linkZiel` im mentionScanner).
 *
 * Ohne verwertbaren Bereich kommt der Text unverändert zurück.
 */
export function markiereFundstelle(
  snippet: string,
  matchStart: number,
  matchEnd: number,
  klasse = "bsc-mention",
): string {
  if (matchEnd <= matchStart || matchStart < 0 || matchEnd > snippet.length) return snippet;
  return (
    snippet.slice(0, matchStart) +
    `<span class="${klasse}">` +
    snippet.slice(matchStart, matchEnd) +
    "</span>" +
    snippet.slice(matchEnd)
  );
}

/**
 * Entfernt Frontmatter und Verszitat aus einer Versnotiz.
 *
 * Im Studienbereich interessiert der eigene Gedanke, nicht die Kopfdaten und
 * nicht der Vers, der ohnehin direkt daneben steht.
 */
export function noteBodyPreview(markdown: string, maxLength = 400): string {
  let text = markdown.slice(frontmatterLength(markdown));

  // Führende Zitatblöcke abtrennen — das ist der eingefügte Verstext.
  const lines = text.split("\n");
  let i = 0;
  while (i < lines.length && (lines[i].trim() === "" || lines[i].trimStart().startsWith(">"))) {
    i++;
  }
  text = lines.slice(i).join("\n").trim();

  if (text.length <= maxLength) return text;
  const abschnitt = text.slice(0, maxLength);
  const anWortgrenze = abschnitt.replace(/\s+\S*$/, "");
  return `${(anWortgrenze.length > maxLength * 0.5 ? anWortgrenze : abschnitt).trim()}…`;
}
