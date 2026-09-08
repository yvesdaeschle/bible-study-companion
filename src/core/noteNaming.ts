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
const UNZULAESSIG = /[[\]#^|/\\:*?"<>]/g;

export const DEFAULT_TITLE_MAX_LENGTH = 60;

/**
 * Bibelstellen-Präfix, z. B. "1Mo 49-14".
 *
 * Bewusst von Hand gebaut und nicht aus `formatRef` abgeleitet: `formatRef`
 * folgt der Schreibweise der Publikationen und schreibt ein Einkapitel-Buch
 * als „Ob 5“ ohne Kapitelzahl. Für einen Dateinamen ist das die falsche
 * Regel — `parseNoteFileName` erwartet „Buch Kapitel-Vers“ und fände die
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
export function shortenTitle(titel: string, maxLength = DEFAULT_TITLE_MAX_LENGTH): string {
  const sauber = titel.replace(UNZULAESSIG, " ").replace(/\s+/g, " ").trim();
  if (sauber.length <= maxLength) return sauber;

  const abschnitt = sauber.slice(0, maxLength);
  const anWortgrenze = abschnitt.replace(/\s+\S*$/, "").trim();
  // Nur an der Wortgrenze kürzen, wenn dabei noch etwas Sinnvolles übrig bleibt.
  const gewaehlt = anWortgrenze.length > maxLength * 0.5 ? anWortgrenze : abschnitt.trim();
  return `${gewaehlt}…`;
}

/**
 * Baut den Dateinamen einer Versnotiz.
 *
 * `titel` ist der markierte Ausschnitt oder, wenn ohne Markierung angelegt,
 * der Verstext.
 */
export function noteFileName(
  ref: ScriptureRef,
  titel: string,
  maxLength = DEFAULT_TITLE_MAX_LENGTH,
): string {
  const praefix = notePrefix(ref);
  const gekuerzt = shortenTitle(titel, maxLength);
  return gekuerzt ? `${praefix} ${gekuerzt}.md` : `${praefix}.md`;
}

/**
 * Findet einen noch freien Dateinamen.
 *
 * Gibt es den Namen schon, wird " (2)", " (3)" … angehängt — dieselbe
 * Schreibweise, die Obsidian selbst beim Duplizieren benutzt.
 */
export function uniqueNoteFileName(
  ref: ScriptureRef,
  titel: string,
  existiert: (dateiname: string) => boolean,
  maxLength = DEFAULT_TITLE_MAX_LENGTH,
): string {
  const basis = noteFileName(ref, titel, maxLength);
  if (!existiert(basis)) return basis;

  const ohneEndung = basis.slice(0, -3);
  for (let n = 2; n < 1000; n++) {
    const kandidat = `${ohneEndung} (${n}).md`;
    if (!existiert(kandidat)) return kandidat;
  }
  // Praktisch unerreichbar; lieber ein Zeitstempel als eine Endlosschleife.
  return `${ohneEndung} (${Date.now()}).md`;
}

/**
 * Anfangsinhalt einer neuen Versnotiz.
 *
 * Das Frontmatter bleibt bewusst schmal: die Verszuordnung, und nur wenn die
 * Notiz aus einer Markierung entstand, deren Wortlaut.
 */
export function noteTemplate(
  ref: ScriptureRef,
  verstext: string,
  uebersetzung: string,
  highlight?: string,
): string {
  // Über `chapterAnchor`, damit der Verweis auch bei einem Einkapitel-Buch
  // die Datei trifft, die es wirklich gibt: `[[Obadja#5]]`, nicht `[[Obadja 1#5]]`.
  const anker = `[[${chapterAnchor(ref.book, ref.chapter)}#${ref.startVerse ?? 1}|${formatRef(ref, true)}]]`;

  // Beide Werte durch dieselbe Regel wie der Medien-Index. Vorher wurde hier
  // nur das Anführungszeichen maskiert — ein Rückstrich oder ein Zeilenumbruch
  // im markierten Ausschnitt hätte die Frontmatter der neuen Notiz zerlegt.
  const zeilen = ["---", `verse: ${zitiere(anker)}`];
  if (highlight) zeilen.push(`highlight: ${zitiere(highlight)}`);
  zeilen.push("---", "");

  zeilen.push(`> [!quote] ${formatRef(ref)} (${uebersetzung})`);
  for (const zeile of verstext.split("\n")) zeilen.push(`> ${zeile}`);
  zeilen.push("", "");

  return zeilen.join("\n");
}

/**
 * Liest die Bibelstelle aus einem Dateinamen zurück.
 *
 * Die Umkehrung von `noteFileName`. Gebraucht wird sie für Notizen ohne
 * Frontmatter — etwa solche, die von Hand oder von einem Vorgänger-Plugin
 * angelegt wurden. Der Name trägt die Stelle ja sichtbar, also soll sie auch
 * gelesen werden, statt die Notiz als blosse Erwähnung zu behandeln.
 *
 *     "1Mo 49-14 ein Esel mit starken Knochen"  →  1. Mose 49:14
 *     "1Ch 7-4 Notiz"                           →  1. Chronika 7:4
 */
export function parseNoteFileName(dateiname: string): ScriptureRef | null {
  const ohneEndung = dateiname.replace(/\.md$/i, "");
  // Buchteil, Kapitel, Bindestrich, Vers — alles Weitere ist der Titel.
  const treffer = /^\s*((?:\d\s*\.?\s*)?[^\d]+?)\s*(\d+)\s*-\s*(\d+)(?:\s|$)/.exec(ohneEndung);
  if (!treffer) return null;

  return parseReference(`${treffer[1]} ${treffer[2]}:${treffer[3]}`);
}
