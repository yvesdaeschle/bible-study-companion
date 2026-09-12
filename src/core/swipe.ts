/**
 * Reads a swipe gesture as page turning.
 *
 * In JW Library you turn pages with your thumb: swiping left means forward,
 * right means back — as with a printed book. The arrows in the header are
 * 44 pixels on the phone and sit right at the top; reading one-handed you
 * cannot reach them without shifting your grip on the device.
 *
 * The thresholds are not taste but separation from three gestures that occur
 * in the same area:
 *
 *   scrolling     vertical, often with some sideways drift
 *   selecting     slow, with a hold at the start
 *   flicking      short and far — that is what is meant here
 *
 * So a gesture has to satisfy all three conditions: far enough, straight
 * enough and fast enough. A slow horizontal movement is more likely a drag on
 * a selection handle than a page turn.
 */

export interface SwipeGesture {
  /** Horizontal distance in pixels. Negative means leftwards. */
  dx: number;
  /** Vertical distance in pixels. */
  dy: number;
  durationMs: number;
}

export type SwipeRichtung = "vor" | "zurueck" | null;

/** Shorter distances are a tremor or an imprecise tap. */
export const SWIPE_MINDESTWEG = 60;

/** Beyond this it was more likely a diagonal scroll. */
export const SWIPE_MAX_DRIFT = 40;

/** Slower than this it was a drag, not a flick. */
export const SWIPE_MAX_DURATION = 600;

/**
 * How close to the screen edge a gesture stops being ours.
 *
 * On the phone Obsidian opens its sidebars with a swipe from the edge. If we
 * joined in there, pulling out the sidebar would also change the chapter — and
 * on the way back the reader would no longer be where they were.
 */
export const SWIPE_RANDZONE = 24;

export function readSwipe(geste: SwipeGesture): SwipeRichtung {
  if (geste.durationMs > SWIPE_MAX_DURATION) return null;
  if (Math.abs(geste.dy) > SWIPE_MAX_DRIFT) return null;
  if (Math.abs(geste.dx) < SWIPE_MINDESTWEG) return null;
  // A gesture that travels as far down as sideways is not a horizontal one.
  // The drift limit alone would let it through over short distances.
  if (Math.abs(geste.dx) <= Math.abs(geste.dy)) return null;

  return geste.dx < 0 ? "vor" : "zurueck";
}

/** Does the gesture start inside the window's edge zone? */
export function amRand(x: number, fensterbreite: number): boolean {
  return x < SWIPE_RANDZONE || x > fensterbreite - SWIPE_RANDZONE;
}
