import type { BibleBook } from "./types";
import { BIBLE_BOOKS } from "../data/bibleBooks";
import { parseReference } from "./referenceParser";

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
 */
let buchMuster: string | null = null;
function getBuchMuster(): string {
  if (buchMuster) return buchMuster;
  const bezeichnungen = new Set<string>();
  for (const buch of BIBLE_BOOKS) {
    bezeichnungen.add(buch.name);
    bezeichnungen.add(buch.shortName);
    for (const alias of buch.abbreviations) bezeichnungen.add(alias);
  }
  buchMuster = [...bezeichnungen]
    .sort((a, b) => b.length - a.length)
    .map(escapeRegex)
    .join("|");
  return buchMuster;
}

/** Nur für Tests: erzwingt den Neuaufbau nach Änderungen an den Daten. */
export function resetMentionPatterns(): void {
  buchMuster = null;
}

function zeileVon(text: string, offset: number): number {
  let zeile = 1;
  for (let i = 0; i < offset && i < text.length; i++) {
    if (text[i] === "\n") zeile++;
  }
  return zeile;
}

/**
 * Sammelt alle Bibelstellen eines Dokuments.
 *
 * Stellen ohne Versangabe ("[[1. Mose 49]]") werden übergangen: sie benennen
 * ein Kapitel, keine Stelle, und würden sonst bei jedem Vers des Kapitels als
 * Erwähnung auftauchen.
 */
export function findMentions(text: string): Mention[] {
  if (!text) return [];
  const treffer: Mention[] = [];
  const belegt: [number, number][] = [];

  // 1) Wiki-Links. Ziel und Anker werden zusammengesetzt gelesen.
  const wikiMuster = /\[\[([^\]|#\n]+?)(?:#([^\]|\n]+?))?(?:\|[^\]\n]*?)?\]\]/g;
  let m: RegExpExecArray | null;
  while ((m = wikiMuster.exec(text)) !== null) {
    const ziel = m[1].trim();
    const anker = m[2]?.trim();
    const stelle = parseReference(anker ? `${ziel}#${anker}` : ziel);
    if (!stelle || stelle.startVerse === null) continue;

    treffer.push({
      book: stelle.book,
      chapter: stelle.chapter,
      startVerse: stelle.startVerse,
      endVerse: stelle.endVerse ?? stelle.startVerse,
      matchText: m[0],
      line: zeileVon(text, m.index),
      offset: m.index,
      form: "wikilink",
    });
    belegt.push([m.index, m.index + m[0].length]);
  }

  // 2) Fliesstext. Was schon in einem Wiki-Link steckt, zählt nicht doppelt.
  const plainMuster = new RegExp(
    `(?<![\\w\\]])(${getBuchMuster()})\\s*(\\d{1,3})\\s*[:,]\\s*(\\d{1,3})(?:\\s*[-–—]\\s*(\\d{1,3}))?`,
    "gi",
  );
  while ((m = plainMuster.exec(text)) !== null) {
    if (belegt.some(([von, bis]) => m!.index >= von && m!.index < bis)) continue;

    const stelle = parseReference(m[0]);
    if (!stelle || stelle.startVerse === null) continue;

    treffer.push({
      book: stelle.book,
      chapter: stelle.chapter,
      startVerse: stelle.startVerse,
      endVerse: stelle.endVerse ?? stelle.startVerse,
      matchText: m[0],
      line: zeileVon(text, m.index),
      offset: m.index,
      form: "plain",
    });
  }

  return treffer.sort((a, b) => a.offset - b.offset);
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
