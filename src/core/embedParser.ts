import type { ScriptureRef } from "./types";
import { parseReference } from "./referenceParser";

/**
 * Erkennt Bibel-Einbettungen.
 *
 * Obsidian kann in `![[…]]` keinen Versbereich auflösen: `![[1. Mose 49#14-15]]`
 * sucht eine Überschrift namens „14-15“ und findet nichts. Diese Datei
 * entscheidet, welche Einbettung das Plugin stattdessen selbst rendert.
 *
 * Erkannt werden all Schreibweisen, die auch sonst gelten:
 *
 *     ![[1. Mose 49#14-15]]   ![[1Mo 49:14-15]]
 *     ![[Matthäus 24#14]]     ![[Genesis 49#14-15]]
 *
 * Bewusst nicht erkannt wird eine Einbettung without Versangabe. `![[1. Mose 49]]`
 * meint das ganze Chapter — das soll Obsidian weiterhin selbst einbetten,
 * statt eine Karte mit fünfzig Versen zu build.
 */

/**
 * Liest das Ziel einer Einbettung.
 *
 * `target` ist der Text zwischen den Klammern, also without `![[` und `]]`.
 * Ein Anzeigetext hinter dem senkrechten Strich wird abgeschnitten.
 */
export function parseEmbedTarget(target: string): ScriptureRef | null {
  if (!target) return null;

  const withoutAlias = target.split("|")[0].trim();
  if (!withoutAlias) return null;

  const reference = parseReference(withoutAlias);
  // Ohne Versangabe bleibt es bei Obsidians eigener Einbettung.
  if (!reference || reference.startVerse === null) return null;

  return reference;
}

/** Wie viele Verse deckt die Einbettung ab? */
export function embedVerseCount(ref: ScriptureRef): number {
  if (ref.startVerse === null) return 0;
  return (ref.endVerse ?? ref.startVerse) - ref.startVerse + 1;
}
