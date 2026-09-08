/**
 * Schneidet den Absatz um eine Fundstelle heraus.
 *
 * Die Karte im Studienbereich soll zeigen, *worum es an der Stelle geht* —
 * nicht den Dateianfang und nicht die YAML-Eigenschaften. Deshalb wird vom
 * Fundort aus nach vorne und hinten bis zur nächsten Leerzeile gesucht.
 */

export interface Snippet {
  /** Der Absatz, ggf. gekürzt. */
  text: string;
  /** Position der Bibelstelle innerhalb von `text`. */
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
 * Beim Start und nach jedem Speichern derselben Datei erneut, und `indiziereIn`
 * gibt innerhalb einer Datei nicht nach.
 *
 * Stattdessen wird von der Fundstelle aus Zeichen für Zeichen gelaufen und beim
 * ersten Absatzumbruch angehalten. Das kostet einen Absatz, nicht eine Datei —
 * und erkennt beide Schreibweisen unterwegs, ohne vorher wissen zu müssen,
 * welche vorliegt.
 */

const LF = 10;
const CR = 13;

/**
 * Anfang des Absatzes, in dem `offset` liegt.
 *
 * Gesucht wird das letzte Zeilenende bei oder vor `offset`, dem eine leere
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
  const ende = text.indexOf("\n---", 3);
  if (ende < 0) return 0;
  const nachTrenner = text.indexOf("\n", ende + 1);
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
   * und der Studienbereich hübe die ersten Zeichen von irgendetwas anderem
   * hervor. Lieber den Absatz zeigen und nichts hervorheben.
   */
  const inDerFrontmatter = offset < beginnDesInhalts;

  // Absatzgrenzen: Leerzeile davor und danach.
  let absatzVon = absatzAnfang(text, sicherOffset);
  if (absatzVon < beginnDesInhalts) absatzVon = beginnDesInhalts;

  const absatzBis = absatzEnde(text, sicherOffset);

  let von = absatzVon;
  let bis = absatzBis;
  let vorneGekuerzt = false;
  let hintenGekuerzt = false;

  if (bis - von > maxLength) {
    // Um die Fundstelle herum beschneiden, statt stumpf vorne zu kappen.
    const spielraum = Math.max(0, Math.floor((maxLength - matchLength) / 2));
    const neuerAnfang = Math.max(von, sicherOffset - spielraum);
    const neuesEnde = Math.min(bis, neuerAnfang + maxLength);

    if (neuerAnfang > von) {
      // An der Wortgrenze ansetzen, nicht mitten im Wort.
      const luecke = text.indexOf(" ", neuerAnfang);
      von = luecke >= 0 && luecke < sicherOffset ? luecke + 1 : neuerAnfang;
      vorneGekuerzt = true;
    }
    if (neuesEnde < bis) {
      const luecke = text.lastIndexOf(" ", neuesEnde);
      bis = luecke > sicherOffset + matchLength ? luecke : neuesEnde;
      hintenGekuerzt = true;
    }
  }

  const roh = text.slice(von, bis);
  const vorneAbgeschnitten = roh.length - roh.replace(/^\s+/, "").length;
  const ausschnitt = roh.trim();

  const matchStart = sicherOffset - von - vorneAbgeschnitten;

  if (inDerFrontmatter) {
    return {
      text: ausschnitt,
      matchStart: 0,
      matchEnd: 0,
      truncatedBefore: vorneGekuerzt,
      truncatedAfter: hintenGekuerzt,
    };
  }

  return {
    text: ausschnitt,
    matchStart: Math.max(0, Math.min(matchStart, ausschnitt.length)),
    matchEnd: Math.max(0, Math.min(matchStart + matchLength, ausschnitt.length)),
    truncatedBefore: vorneGekuerzt,
    truncatedAfter: hintenGekuerzt,
  };
}

/**
 * Umschliesst die Fundstelle im Auszug mit einem Markierungselement.
 *
 * Der Auszug wird im Studienbereich als Markdown gerendert — vorher stand er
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
  auszug: string,
  matchStart: number,
  matchEnd: number,
  klasse = "bsc-mention",
): string {
  if (matchEnd <= matchStart || matchStart < 0 || matchEnd > auszug.length) return auszug;
  return (
    auszug.slice(0, matchStart) +
    `<span class="${klasse}">` +
    auszug.slice(matchStart, matchEnd) +
    "</span>" +
    auszug.slice(matchEnd)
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
  const zeilen = text.split("\n");
  let i = 0;
  while (i < zeilen.length && (zeilen[i].trim() === "" || zeilen[i].trimStart().startsWith(">"))) {
    i++;
  }
  text = zeilen.slice(i).join("\n").trim();

  if (text.length <= maxLength) return text;
  const abschnitt = text.slice(0, maxLength);
  const anWortgrenze = abschnitt.replace(/\s+\S*$/, "");
  return `${(anWortgrenze.length > maxLength * 0.5 ? anWortgrenze : abschnitt).trim()}…`;
}
