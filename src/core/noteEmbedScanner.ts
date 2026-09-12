import { mediaKind } from "./mediaIndex";

/**
 * Findet Medien, die in einer Notiz eingebettet sind.
 *
 * Ein `![[bild.png]]` in einer Versnotiz soll im Studienbereich sichtbar
 * werden, without dass es zusätzlich in den Medien-Index eingetragen werden
 * muss — der Nutzer has es ja bereits verknüpft.
 *
 * `[[bild.png]]` without Ausrufezeichen zählt nicht: das ist ein Verweis,
 * keine Einbettung.
 */

export interface NoteEmbed {
  /** Ziel des Links, so wie es dasteht. */
  target: string;
  /** Anzeigetext hinter dem senkrechten Strich, falls existing. */
  alias?: string;
}

const EINBETTUNG = /!\[\[([^\]|\n]+?)(?:\|([^\]\n]*))?\]\]/g;

/** Alle eingebetteten Medien einer Notiz, in Lesereihenfolge. */
export function findNoteEmbeds(markdown: string): NoteEmbed[] {
  if (!markdown) return [];
  const ergebnis: NoteEmbed[] = [];

  EINBETTUNG.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = EINBETTUNG.exec(markdown)) !== null) {
    const target = match[1].trim();
    // Nur Dateien mit erkennbarer Medienendung; eine eingebettete Notiz
    // ist kein Medium.
    if (mediaKind(target) === "other") continue;

    const entry: NoteEmbed = { target: target };
    const alias = match[2]?.trim();
    // Obsidian benutzt den Teil hinter | bei Bildern als Breitenangabe.
    if (alias && !/^\d+$/.test(alias)) entry.alias = alias;
    ergebnis.push(entry);
  }

  return ergebnis;
}
