import { mediaKind } from "./mediaIndex";

/**
 * Findet Medien, die in einer Notiz eingebettet sind.
 *
 * Ein `![[bild.png]]` in einer Versnotiz soll im Studienbereich sichtbar
 * werden, ohne dass es zusätzlich in den Medien-Index eingetragen werden
 * muss — der Nutzer hat es ja bereits verknüpft.
 *
 * `[[bild.png]]` ohne Ausrufezeichen zählt nicht: das ist ein Verweis,
 * keine Einbettung.
 */

export interface NoteEmbed {
  /** Ziel des Links, so wie es dasteht. */
  target: string;
  /** Anzeigetext hinter dem senkrechten Strich, falls vorhanden. */
  alias?: string;
}

const EINBETTUNG = /!\[\[([^\]|\n]+?)(?:\|([^\]\n]*))?\]\]/g;

/** Alle eingebetteten Medien einer Notiz, in Lesereihenfolge. */
export function findNoteEmbeds(markdown: string): NoteEmbed[] {
  if (!markdown) return [];
  const ergebnis: NoteEmbed[] = [];

  EINBETTUNG.lastIndex = 0;
  let treffer: RegExpExecArray | null;
  while ((treffer = EINBETTUNG.exec(markdown)) !== null) {
    const ziel = treffer[1].trim();
    // Nur Dateien mit erkennbarer Medienendung; eine eingebettete Notiz
    // ist kein Medium.
    if (mediaKind(ziel) === "other") continue;

    const eintrag: NoteEmbed = { target: ziel };
    const alias = treffer[2]?.trim();
    // Obsidian benutzt den Teil hinter | bei Bildern als Breitenangabe.
    if (alias && !/^\d+$/.test(alias)) eintrag.alias = alias;
    ergebnis.push(eintrag);
  }

  return ergebnis;
}
