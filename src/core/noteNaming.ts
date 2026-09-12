import type { ScriptureRef } from "./types";
import { formatRef, parseReference } from "./referenceParser";
import { chapterAnchor } from "./pathResolver";
import { zitiere } from "./yaml";

/**
 * Benennung der Versnotizen in Notes/Bibelstudium/.
 *
 * Der Dateiname beginnt immer mit der Bibelstelle und trägt dahinter den
 * Titel — entweder den markierten Ausschnitt oder den ganzen Vers:
 *
 *     1Mo 49-14 ein Esel mit starken Knochen.md
 *     1Mo 49-14 Ịssachar ist ein Esel mit starken Knochen, der sich….md
 *
 * Das Präfix bleibt immer vollständig, gekürzt wird nur der Titelteil — sonst
 * verlöre der Name gerade das, was ihn eindeutig macht.
 */

/** In Obsidian-Dateinamen unzulässige Zeichen. */
const INVALID = /[[\]#^|/\\:*?"<>]/g;

export const DEFAULT_TITLE_MAX_LENGTH = 60;

/**
 * Bibelstellen-Präfix, z. B. "1Mo 49-14".
 *
 * Bewusst from Hand built und nicht aus `formatRef` abgeleitet: `formatRef`
 * folgt der Schreibweise der Publikationen und schreibt ein Einkapitel-Buch
 * als „Ob 5“ without Kapitelzahl. Für einen Dateinamen ist das die falsche
 * Regel — `parseNoteFileName` expected „Buch Chapter-Vers“ und fände die
 * Stelle sonst nicht mehr. Anzeige und Dateiname sind zwei Dinge.
 */
export function notePrefix(ref: ScriptureRef): string {
  return `${ref.book.shortName} ${ref.chapter}-${ref.startVerse ?? 1}`;
}

/**
 * Kürzt einen Titel an der Wortgrenze.
 *
 * Ein einzelnes überlanges Wort wird hart geschnitten — sonst bliebe der
 * Titel leer, und der Dateiname bestünde nur noch aus dem Präfix.
 */
export function shortenTitle(title: string, maxLength = DEFAULT_TITLE_MAX_LENGTH): string {
  const clean = title.replace(INVALID, " ").replace(/\s+/g, " ").trim();
  if (clean.length <= maxLength) return clean;

  const section = clean.slice(0, maxLength);
  const anWortgrenze = section.replace(/\s+\S*$/, "").trim();
  // Nur an der Wortgrenze kürzen, wenn dabei noch etwas Sinnvolles übrig bleibt.
  const selected = anWortgrenze.length > maxLength * 0.5 ? anWortgrenze : section.trim();
  return `${selected}…`;
}

/**
 * Baut den Dateinamen einer Versnotiz.
 *
 * `title` ist der markierte Ausschnitt oder, wenn without Markierung created,
 * der Verstext.
 */
export function noteFileName(
  ref: ScriptureRef,
  title: string,
  maxLength = DEFAULT_TITLE_MAX_LENGTH,
): string {
  const prefix = notePrefix(ref);
  const truncated = shortenTitle(title, maxLength);
  return truncated ? `${prefix} ${truncated}.md` : `${prefix}.md`;
}

/**
 * Findet einen noch freien Dateinamen.
 *
 * Gibt es den Namen schon, wird " (2)", " (3)" … angehängt — dieselbe
 * Schreibweise, die Obsidian selbst beim Duplizieren benutzt.
 */
export function uniqueNoteFileName(
  ref: ScriptureRef,
  title: string,
  existiert: (fileName: string) => boolean,
  maxLength = DEFAULT_TITLE_MAX_LENGTH,
): string {
  const basis = noteFileName(ref, title, maxLength);
  if (!existiert(basis)) return basis;

  const withoutExtension = basis.slice(0, -3);
  for (let n = 2; n < 1000; n++) {
    const kandidat = `${withoutExtension} (${n}).md`;
    if (!existiert(kandidat)) return kandidat;
  }
  // Praktisch unerreichbar; lieber ein Zeitstempel als eine Endlosschleife.
  return `${withoutExtension} (${Date.now()}).md`;
}

/**
 * Anfangsinhalt einer neuen Versnotiz.
 *
 * Das Frontmatter bleibt bewusst narrow: die Verszuordnung, und nur wenn die
 * Notiz aus einer Markierung entstand, deren Wortlaut.
 */
export function noteTemplate(
  ref: ScriptureRef,
  _verseText: string,
  _translation: string,
  highlight?: string,
): string {
  // Über `chapterAnchor`, damit der Verweis auch bei einem Einkapitel-Buch
  // die Datei trifft, die es wirklich gibt: `[[Obadja#5]]`, nicht `[[Obadja 1#5]]`.
  const anchor = `[[${chapterAnchor(ref.book, ref.chapter)}#${ref.startVerse ?? 1}|${formatRef(ref, true)}]]`;

  // Beide Werte durch dieselbe Regel wie der Medien-Index. Vorher wurde hier
  // nur das Anführungszeichen maskiert — ein Rückstrich oder ein Zeilenumbruch
  // im markierten Ausschnitt hätte die Frontmatter der neuen Notiz zerlegt.
  const lines = ["---", `verse: ${zitiere(anchor)}`];
  if (highlight) lines.push(`highlight: ${zitiere(highlight)}`);
  lines.push("---", "");

  return lines.join("\n");
}

/**
 * Liest die Bibelstelle aus einem Dateinamen zurück.
 *
 * Die Umkehrung from `noteFileName`. Gebraucht wird sie für Notizen without
 * Frontmatter — etwa solche, die from Hand oder from einem Vorgänger-Plugin
 * created wurden. Der Name trägt die Stelle ja sichtbar, also soll sie auch
 * readBack werden, statt die Notiz als blosse Erwähnung zu behandeln.
 *
 *     "1Mo 49-14 ein Esel mit starken Knochen"  →  1. Mose 49:14
 *     "1Ch 7-4 Notiz"                           →  1. Chronika 7:4
 */
export function parseNoteFileName(fileName: string): ScriptureRef | null {
  const withoutExtension = fileName.replace(/\.md$/i, "");
  // Buchteil, Chapter, Bindestrich, Vers — everything Weitere ist der Titel.
  const match = /^\s*((?:\d\s*\.?\s*)?[^\d]+?)\s*(\d+)\s*-\s*(\d+)(?:\s|$)/.exec(withoutExtension);
  if (!match) return null;

  return parseReference(`${match[1]} ${match[2]}:${match[3]}`);
}
