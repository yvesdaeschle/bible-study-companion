import type { BibleBook } from "./types";
import { BIBLE_BOOKS } from "../data/bibleBooks";
import { parseReference } from "./referenceParser";
import { frontmatterLength } from "./snippetExtractor";

/**
 * Findet Bibelstellen in beliebigen Vault-Notizen.
 *
 * Zwei Schreibweisen kommen im Vault vor:
 *
 *   [[1. Mose 49#14]]        Wiki-Link, auch mit Alias und Bereich
 *   1Mo 49:14                reiner Fliesstext
 *
 * Für den Fliesstext wird der Ausdruck aus den Buchnamen und Kürzeln der
 * Datenbasis gebaut, nicht geraten. Ein allgemeines Muster wie "Wort Zahl
 * Doppelpunkt Zahl" würde Uhrzeiten, Seitenzahlen und Verhältnisse
 * mitschleifen; so trifft es nur, was wirklich ein Buch benennt.
 */

export interface Mention {
  book: BibleBook;
  chapter: number;
  startVerse: number;
  endVerse: number;
  /** Der gefundene Text, so wie er in der Datei steht. */
  matchText: string;
  /** Zeilennummer, ab 1 gezählt. */
  line: number;
  /** Zeichenposition im gesamten Text. */
  offset: number;
  form: "wikilink" | "plain";
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Alternative aller Buchbezeichnungen, längste zuerst.
 *
 * Die Reihenfolge ist wesentlich: stünde "Mose" vor "1. Mose", bliebe die
 * führende Ziffer beim Treffer aussen vor.
 *
 * Jede Bezeichnung steht in beiden Unicode-Schreibweisen darin. Der Ausdruck
 * läuft gegen den *rohen* Dateiinhalt, und unter macOS kommt ein Umlaut je nach
 * Quelle als ein Zeichen oder als Buchstabe plus kombinierendes Trema an — aus
 * dem Finder, aus einem Dateinamen, aus älteren Programmen. Ein zerlegtes
 * „Matthäus 24:14" wurde dadurch schlicht nicht gefunden, während
 * `[[Matthäus 24#14]]` weiterhin traf: Wiki-Links gehen durch `parseReference`
 * und damit durch `normalizeBookKey`, das normalisiert.
 *
 * Den Heuhaufen zu normalisieren wäre der falsche Weg — das verschöbe alle
 * Zeichenpositionen, an denen `extractSnippet` und „Zeile X anspringen" hängen.
 * Die Nadel gibt es dafür zweimal; das `Set` wirft weg, was zusammenfällt, und
 * für die 60 Bücher ohne Umlaut ändert sich nichts.
 */
let buchMuster: string | null = null;
function getBuchMuster(): string {
  if (buchMuster) return buchMuster;
  const bezeichnungen = new Set<string>();
  const merke = (wort: string) => {
    bezeichnungen.add(wort.normalize("NFC"));
    bezeichnungen.add(wort.normalize("NFD"));
  };
  for (const buch of BIBLE_BOOKS) {
    merke(buch.name);
    merke(buch.shortName);
    for (const alias of buch.abbreviations) merke(alias);
  }
  buchMuster = [...bezeichnungen]
    .sort((a, b) => b.length - a.length)
    .map(escapeRegex)
    .join("|");
  return buchMuster;
}

/**
 * Bezeichnungen, die im Deutschen auch gewöhnliche Wörter sind.
 *
 * "Termin Mi 5, 6 Uhr" ist kein Micha, "das ist mal 3, 5 so viel" kein
 * Maleachi und "es ist da 2, 3 Wochen her" kein Daniel. Das Komma trennt im
 * Deutschen aber auch Aufzählungen, und genau daran hängen diese Fehlalarme.
 *
 * Für diese Bezeichnungen wird im Fliesstext deshalb der Doppelpunkt verlangt,
 * der nichts anderes bedeuten kann. "Mi 5:6" wird weiterhin gefunden, "Mi 5, 6"
 * nicht mehr. Wiki-Links sind nicht betroffen — wer `[[Micha 5#6]]` schreibt,
 * meint es so.
 */
const MEHRDEUTIG = new Set(["am", "da", "hi", "mi", "na", "mal", "ob", "job"]);

/**
 * Der fertig übersetzte Fliesstext-Ausdruck.
 *
 * Die Alternative umfasst rund vierhundert Bezeichnungen; sie bei jedem
 * Dokument neu zu übersetzen kostete über einen ganzen Vault spürbar Zeit.
 * Der Ausdruck trägt `g` und damit `lastIndex` — er wird vor jedem Gebrauch
 * zurückgesetzt, und da nichts hier `await` benutzt, kann sich kein zweiter
 * Durchlauf dazwischenschieben.
 */
let plainMuster: RegExp | null = null;
function getPlainMuster(): RegExp {
  if (!plainMuster) {
    plainMuster = new RegExp(
      `(?<![\\w\\]])(${getBuchMuster()})[ \\t]*(\\d{1,3})[ \\t]*([:,])[ \\t]*(\\d{1,3})(?:[ \\t]*[-–—][ \\t]*(\\d{1,3}))?`,
      "gi",
    );
  }
  plainMuster.lastIndex = 0;
  return plainMuster;
}

/** Nur für Tests: erzwingt den Neuaufbau nach Änderungen an den Daten. */
export function resetMentionPatterns(): void {
  buchMuster = null;
  plainMuster = null;
}

/**
 * Zeichenposition jeder Zeile, einmal je Dokument.
 *
 * Vorher zählte jede Fundstelle die Zeilenumbrüche von vorn — was bei vielen
 * Stellen in einer Datei quadratisch wird. Gemessen an einer erfundenen, aber
 * nicht unmöglichen Datei: 1000 Fundstellen 50 ms, 2000 172 ms, 4000 842 ms,
 * 8000 2757 ms. Da `indiziereIn` innerhalb einer Datei nicht nachgibt, stand
 * die Oberfläche so lange still — und nach jedem Speichern erneut.
 */
function zeilenAnfaenge(text: string): number[] {
  const anfaenge = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\n") anfaenge.push(i + 1);
  }
  return anfaenge;
}

/** Zeilennummer (ab 1) zu einer Zeichenposition. */
function zeileVon(anfaenge: number[], offset: number): number {
  let links = 0;
  let rechts = anfaenge.length - 1;
  while (links < rechts) {
    const mitte = (links + rechts + 1) >> 1;
    if (anfaenge[mitte] <= offset) links = mitte;
    else rechts = mitte - 1;
  }
  return links + 1;
}

export interface FindMentionsOptions {
  /**
   * Fundstellen in der YAML-Frontmatter übergehen.
   *
   * Der Studienbereich zeigt zu jeder Erwähnung den Absatz, in dem sie steht —
   * und das Frontmatter zeigt er ausdrücklich nicht. Eine Fundstelle dort
   * liesse sich also gar nicht darstellen: der Auszug begänne beim ersten
   * Absatz des Rumpfes, in dem die Stelle nicht vorkommt, und die
   * Hervorhebung sässe auf fremdem Text.
   *
   * Für eigene Versnotizen ist das folgenlos — deren Zuordnung kommt aus dem
   * Feld `verse` selbst, nicht aus dieser Suche.
   */
  skipFrontmatter?: boolean;
}

/**
 * Sammelt alle Bibelstellen eines Dokuments.
 *
 * Stellen ohne Versangabe ("[[1. Mose 49]]") werden übergangen: sie benennen
 * ein Kapitel, keine Stelle, und würden sonst bei jedem Vers des Kapitels als
 * Erwähnung auftauchen.
 *
 * Positionen sind immer absolut im übergebenen Text — auch wenn das
 * Frontmatter übersprungen wird.
 */
export function findMentions(text: string, optionen: FindMentionsOptions = {}): Mention[] {
  if (!text) return [];
  const treffer: Mention[] = [];
  const belegt: [number, number][] = [];
  const koerperAb = optionen.skipFrontmatter ? frontmatterLength(text) : 0;
  const anfaenge = zeilenAnfaenge(text);

  // 1) Wiki-Links. Ziel und Anker werden zusammengesetzt gelesen.
  const wikiMuster = /\[\[([^\]|#\n]+?)(?:#([^\]|\n]+?))?(?:\|[^\]\n]*?)?\]\]/g;
  let m: RegExpExecArray | null;
  while ((m = wikiMuster.exec(text)) !== null) {
    const ziel = m[1].trim();
    const anker = m[2]?.trim();
    const stelle = parseReference(anker ? `${ziel}#${anker}` : ziel);
    if (!stelle || stelle.startVerse === null) continue;
    if (m.index < koerperAb) continue;

    treffer.push({
      book: stelle.book,
      chapter: stelle.chapter,
      startVerse: stelle.startVerse,
      endVerse: stelle.endVerse ?? stelle.startVerse,
      matchText: m[0],
      line: zeileVon(anfaenge, m.index),
      offset: m.index,
      form: "wikilink",
    });
    belegt.push([m.index, m.index + m[0].length]);
  }

  // 2) Fliesstext. Was schon in einem Wiki-Link steckt, zählt nicht doppelt.
  /*
   * Innen nur Leerzeichen und Tabulatoren, kein `\s`.
   *
   * Mit `\s*` lief der Ausdruck über Zeilen- und Absatzgrenzen. Eine
   * Aufzählung
   *
   *     - Jes 40:8
   *
   *     - 12 Punkte
   *
   * wurde dadurch als *ein* Treffer "Jes 40:8\n\n- 12" gelesen: der Bindestrich
   * des zweiten Listenpunktes galt als Bereichsstrich. Ergebnis war Jesaja
   * 40:8-12 — vier Verse, die niemand erwähnt hat, mit Abzeichen und Karte.
   * Eine Bibelstelle steht immer in einer Zeile.
   */
  /*
   * `belegt` ist nach Anfang sortiert (der Ausdruck läuft von links nach
   * rechts) und überschneidungsfrei, und auch die Fliesstext-Treffer kommen
   * aufsteigend. Ein mitlaufender Zeiger genügt deshalb; ein `some()` über
   * alle Wiki-Links war der zweite quadratische Anteil.
   */
  const muster = getPlainMuster();
  let belegtAb = 0;
  while ((m = muster.exec(text)) !== null) {
    while (belegtAb < belegt.length && belegt[belegtAb][1] <= m.index) belegtAb++;
    if (belegtAb < belegt.length && m.index >= belegt[belegtAb][0]) continue;

    // Mehrdeutige Kurzformen nur mit Doppelpunkt (siehe MEHRDEUTIG).
    if (m[3] === "," && MEHRDEUTIG.has(m[1].toLowerCase().replace(/[.\s]/g, ""))) continue;

    const stelle = parseReference(m[0]);
    if (!stelle || stelle.startVerse === null) continue;
    if (m.index < koerperAb) continue;

    treffer.push({
      book: stelle.book,
      chapter: stelle.chapter,
      startVerse: stelle.startVerse,
      endVerse: stelle.endVerse ?? stelle.startVerse,
      matchText: m[0],
      line: zeileVon(anfaenge, m.index),
      offset: m.index,
      form: "plain",
    });
  }

  return treffer.sort((a, b) => a.offset - b.offset);
}

/**
 * Das Linkziel einer Erwähnung, wenn sie ein Wiki-Link ist — sonst `null`.
 *
 * Gebraucht vom Studienbereich: der Auszug wird als Markdown gerendert, und
 * danach ist von `[[1. Mose 1#1-3]]` nur noch ein `<a>` übrig. Woran man es
 * wiedererkennt, ist sein Ziel — dasselbe, das Obsidian in `data-href` schreibt.
 * Ein Anzeigetext hinter dem senkrechten Strich gehört nicht dazu.
 */
export function linkZiel(matchText: string): string | null {
  const treffer = /^!?\[\[([^\]|]+)(?:\|[^\]]*)?\]\]$/.exec(matchText.trim());
  return treffer ? treffer[1].trim() : null;
}

/** Deckt eine Erwähnung den gesuchten Vers ab? */
export function mentionCoversVerse(
  mention: Mention,
  book: BibleBook,
  chapter: number,
  verse: number,
): boolean {
  return (
    mention.book.number === book.number &&
    mention.chapter === chapter &&
    verse >= mention.startVerse &&
    verse <= mention.endVerse
  );
}

/** Schlüssel für den Index: "1. Mose 49:14". */
export function verseKey(book: BibleBook, chapter: number, verse: number): string {
  return `${book.name} ${chapter}:${verse}`;
}

/** Alle Versschlüssel, die eine Erwähnung abdeckt. */
export function mentionKeys(mention: Mention): string[] {
  const schluessel: string[] = [];
  for (let v = mention.startVerse; v <= mention.endVerse; v++) {
    schluessel.push(verseKey(mention.book, mention.chapter, v));
  }
  return schluessel;
}
