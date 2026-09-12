/**
 * Deutet eine Wischgeste als Blättern.
 *
 * In der JW Library blättert man mit dem Daumen: nach links wischen heisst
 * vorwärts, nach rechts zurück — wie beim gedruckten Buch. Die Pfeile in der
 * Kopfzeile sind auf dem Telefon 38 Pixel gross und liegen ganz oben; wer
 * einhändig liest, kommt dort nicht hin, ohne das Gerät umzugreifen.
 *
 * Die Schwellen sind kein Geschmack, sondern Abgrenzung gegen drei Gesten,
 * die im selben Bereich vorkommen:
 *
 *   Scrollen      senkrecht, oft mit etwas seitlichem Versatz
 *   Markieren     langsam, mit Halten am Anfang
 *   Schubsen      kurz und weit — das hier ist gemeint
 *
 * Deshalb muss eine Geste alle drei Bedingungen erfüllen: weit genug, gerade
 * genug und schnell genug. Eine langsame waagerechte Bewegung ist eher ein
 * Ziehen am Auswahlgriff als ein Blättern.
 */

export interface SwipeGesture {
  /** Waagerechter Weg in Pixeln. Negativ heisst nach links. */
  dx: number;
  /** Senkrechter Weg in Pixeln. */
  dy: number;
  dauerMs: number;
}

export type SwipeRichtung = "vor" | "zurueck" | null;

/** Kürzere Wege sind Zittern oder ein ungenauer Tipp. */
export const SWIPE_MINDESTWEG = 60;

/** Darüber war es eher ein schräges Scrollen. */
export const SWIPE_HOECHSTABWEICHUNG = 40;

/** Langsamer war es ein Ziehen, kein Schubsen. */
export const SWIPE_HOECHSTDAUER = 600;

/**
 * Wie nah am Bildschirmrand eine Geste nicht mehr uns gehört.
 *
 * Obsidian öffnet auf dem Telefon seine Seitenleisten mit einem Wisch vom
 * Rand her. Fingen wir dort mit, bekäme der Nutzer beim Aufziehen der
 * Seitenleiste zusätzlich einen Kapitelwechsel — und hätte beim Zurückgehen
 * nicht mehr die Stelle, an der er war.
 */
export const SWIPE_RANDZONE = 24;

export function deuteSwipe(geste: SwipeGesture): SwipeRichtung {
  if (geste.dauerMs > SWIPE_HOECHSTDAUER) return null;
  if (Math.abs(geste.dy) > SWIPE_HOECHSTABWEICHUNG) return null;
  if (Math.abs(geste.dx) < SWIPE_MINDESTWEG) return null;
  // Eine Geste, die ebenso weit nach unten wie zur Seite geht, ist keine
  // waagerechte. Die Abweichungsgrenze allein liesse sie bei kurzen Wegen
  // durch.
  if (Math.abs(geste.dx) <= Math.abs(geste.dy)) return null;

  return geste.dx < 0 ? "vor" : "zurueck";
}

/** Liegt der Beginn der Geste in der Randzone des Fensters? */
export function amRand(x: number, fensterbreite: number): boolean {
  return x < SWIPE_RANDZONE || x > fensterbreite - SWIPE_RANDZONE;
}
