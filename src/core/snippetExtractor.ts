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
 * Absatzgrenzen, in beiden Zeilenende-Schreibweisen.
 *
 * Eine Suche nach `\n\n` allein greift in einer Datei mit CRLF nie: dort
 * steht zwischen zwei Absätzen `\r\n\r\n`, und darin kommt `\n\n` nicht
 * vor. Der Auszug umfasste dann die ganze Datei und wurde stumpf um die
 * Fundstelle herum beschnitten — quer über Absatzgrenzen hinweg.
 *
 * Die beiden Muster können sich nicht überlappen, deshalb genügt es, beide zu
 * suchen und den näheren zu nehmen.
 */

/** Anfang des Absatzes, in dem `offset` liegt. */
function absatzAnfang(text: string, offset: number): number {
  const lf = text.lastIndexOf("\n\n", offset);
  const crlf = text.lastIndexOf("\r\n\r\n", offset);
  return Math.max(lf < 0 ? 0 : lf + 2, crlf < 0 ? 0 : crlf + 4);
}

/** Ende des Absatzes, in dem `offset` liegt — sonst das Dateiende. */
function absatzEnde(text: string, offset: number): number {
  const lf = text.indexOf("\n\n", offset);
  const crlf = text.indexOf("\r\n\r\n", offset);
  if (lf < 0 && crlf < 0) return text.length;
  if (lf < 0) return crlf;
  if (crlf < 0) return lf;
  return Math.min(lf, crlf);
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
