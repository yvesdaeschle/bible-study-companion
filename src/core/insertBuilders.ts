import type { ScriptureRef } from "./types";
import { formatRef } from "./referenceParser";
import { chapterAnchor } from "./pathResolver";

/**
 * Baut die Textbausteine, die das Quick-Insert-Modal in eine Notiz schreibt.
 *
 * Drei Formen, drei Zwecke:
 *
 *   Link        [[1. Mose 49#14|1Mo 49:14, 15]]
 *   Einbettung  ![[1. Mose 49#14-15]]
 *   Zitat       > [!quote] 1. Mose 49:14, 15 (NWÜ)
 *
 * Der Link ankert immer auf dem *Anfangsvers*, auch wenn er einen Bereich
 * anzeigt. Nur so springt Obsidians eigene Navigation an die richtige Stelle —
 * eine Überschrift „14-15“ gibt es in der Kapiteldatei nicht.
 */

export interface QuoteVerse {
  number: number;
  text: string;
}

/**
 * Anker für Wiki-Links: Kapiteldatei und Anfangsvers.
 *
 * Der Dateiteil kommt aus `chapterAnchor` und nicht aus `${name} ${chapter}`:
 * bei einem Einkapitel-Buch heisst die Datei `Obadja.md`, ein `[[Obadja 1#5]]`
 * fände sie nicht.
 */
export function anchorFor(ref: ScriptureRef): string {
  return `${chapterAnchor(ref.book, ref.chapter)}#${ref.startVerse ?? 1}`;
}

/**
 * Wiki-Link mit Kurzform als Anzeigetext.
 *
 * Bei einem ganzen Kapitel entfällt der Anker.
 */
export function buildLink(ref: ScriptureRef): string {
  if (ref.startVerse === null) {
    return `[[${chapterAnchor(ref.book, ref.chapter)}|${formatRef(ref, true)}]]`;
  }
  return `[[${anchorFor(ref)}|${formatRef(ref, true)}]]`;
}

/**
 * Einbettung, die der Nachbearbeiter zur Scripture-Karte macht.
 *
 * Der Bereich steht hier ausgeschrieben — anders als beim Link, denn diese
 * Form liest das Plugin selbst.
 */
export function buildEmbed(ref: ScriptureRef): string {
  if (ref.startVerse === null) return `![[${chapterAnchor(ref.book, ref.chapter)}]]`;

  const end = ref.endVerse ?? ref.startVerse;
  const area = end > ref.startVerse ? `${ref.startVerse}-${end}` : `${ref.startVerse}`;
  return `![[${chapterAnchor(ref.book, ref.chapter)}#${area}]]`;
}

/**
 * Zitatblock mit Quellenangabe.
 *
 * Bei mehreren Versen bekommt jeder seine Nummer vorangestellt; bei einem
 * einzelnen wäre sie nur Rauschen, die Quellenangabe steht ja darüber.
 */
export function buildQuote(
  ref: ScriptureRef,
  verses: QuoteVerse[],
  uebersetzung: string,
): string {
  const lines = [`> [!quote] ${formatRef(ref)} (${uebersetzung})`];

  if (verses.length === 0) {
    lines.push(">");
    return lines.join("\n");
  }

  for (const verse of verses) {
    const content = verses.length > 1 ? `**${verse.number}** ${verse.text}` : verse.text;
    // Mehrzeilige Verse bleiben mehrzeilig, jede Zeile im Zitatblock.
    for (const line of content.split("\n")) lines.push(`> ${line}`);
  }

  return lines.join("\n");
}
