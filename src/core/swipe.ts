/**
 * Reads a swipe gesture as page turning.
 *
 * In JW Library you turn pages with your thumb: swiping left means forward,
 * right means back — as with a printed book. The arrows in the header are
 * 44 pixels on the phone and sit right at the top; reading one-handed you
 * cannot reach them without shifting your grip on the device.
 *
 * The thresholds are not keyDef but separation from three gestures that occur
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

interface SwipeGesture {
  /** Horizontal distance in pixels. Negative means leftwards. */
  dx: number;
  /** Vertical distance in pixels. */
  dy: number;
  durationMs: number;
}

export type SwipeDirection = "forward" | "back" | null;

/** Shorter distances are a tremor or an imprecise tap. */
export const SWIPE_MIN_DISTANCE = 60;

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
export const SWIPE_EDGE_ZONE = 24;

export function readSwipe(gesture: SwipeGesture): SwipeDirection {
  if (
    !Number.isFinite(gesture.dx) ||
    !Number.isFinite(gesture.dy) ||
    !Number.isFinite(gesture.durationMs) ||
    gesture.durationMs < 0
  ) {
    return null;
  }
  if (gesture.durationMs > SWIPE_MAX_DURATION) return null;
  if (Math.abs(gesture.dy) > SWIPE_MAX_DRIFT) return null;
  if (Math.abs(gesture.dx) < SWIPE_MIN_DISTANCE) return null;
  // A gesture that travels as far down as sideways is not a horizontal one.
  // The drift limit alone would let it through over short distances.
  if (Math.abs(gesture.dx) <= Math.abs(gesture.dy)) return null;

  return gesture.dx < 0 ? "forward" : "back";
}

/** Does the gesture start inside the window's edge zone? */
export function atEdge(x: number, windowWidth: number): boolean {
  return x < SWIPE_EDGE_ZONE || x > windowWidth - SWIPE_EDGE_ZONE;
}
