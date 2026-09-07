import type { ScriptureRef } from "./types";
import { parseReference } from "./referenceParser";

/**
 * Erkennt Bibel-Einbettungen.
 *
 * Obsidian kann in `![[…]]` keinen Versbereich auflösen: `![[1. Mose 49#14-15]]`
 * sucht eine Überschrift namens „14-15“ und findet nichts. Diese Datei
 * entscheidet, welche Einbettung das Plugin stattdessen selbst rendert.
 *
 * Erkannt werden alle Schreibweisen, die auch sonst gelten:
 *
 *     ![[1. Mose 49#14-15]]   ![[1Mo 49:14-15]]
 *     ![[Matthäus 24#14]]     ![[Genesis 49#14-15]]
 *
 * Bewusst nicht erkannt wird eine Einbettung ohne Versangabe. `![[1. Mose 49]]`
 * meint das ganze Kapitel — das soll Obsidian weiterhin selbst einbetten,
 * statt eine Karte mit fünfzig Versen zu bauen.
 */

/**
 * Liest das Ziel einer Einbettung.
 *
 * `ziel` ist der Text zwischen den Klammern, also ohne `![[` und `]]`.
 * Ein Anzeigetext hinter dem senkrechten Strich wird abgeschnitten.
 */
export function parseEmbedTarget(ziel: string): ScriptureRef | null {
  if (!ziel) return null;

  const ohneAlias = ziel.split("|")[0].trim();
  if (!ohneAlias) return null;

  const stelle = parseReference(ohneAlias);
  // Ohne Versangabe bleibt es bei Obsidians eigener Einbettung.
  if (!stelle || stelle.startVerse === null) return null;

  return stelle;
}

/** Wie viele Verse deckt die Einbettung ab? */
export function embedVerseCount(ref: ScriptureRef): number {
  if (ref.startVerse === null) return 0;
  return (ref.endVerse ?? ref.startVerse) - ref.startVerse + 1;
}
