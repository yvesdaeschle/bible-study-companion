import { readSwipe, SWIPE_MAX_DRIFT, type SwipeDirection } from "../core/swipe";

/** Edge zone wide enough to leave iOS/iPadOS system back-swipe and Split View edges untouched. */
const ELEMENT_EDGE_ZONE = 32;

/**
 * Turning pages with your thumb, wired to an element.
 *
 * Swiping left means forward, right means back. On the phone the arrows in the
 * header are the only way to the next chapter and sit right at the top —
 * one-handed you cannot reach them without shifting your grip.
 *
 * Moved out of the reader unchanged. It reads the gesture and reports a
 * direction; what a page turn does, and when a gesture must not count (a
 * selection, an open menu), belong to the caller.
 */

interface SwipeGestureOptions {
  el: HTMLElement;
  /** Registers a DOM listener that is removed when the view closes. */
  listen: <E extends Event = Event>(
    target: EventTarget,
    type: string,
    callback: (event: E) => void,
    options?: AddEventListenerOptions,
  ) => void;
  /** The width of the window the element sits in; the edge belongs to Obsidian's sidebars. */
  windowWidth: () => number;
  /** True while something else claims the gesture: a selection, an open menu. */
  blocked: () => boolean;
  onSwipe: (direction: NonNullable<SwipeDirection>) => void;
}

export function listenForSwipe(o: SwipeGestureOptions): void {
  /** Start of the swipe gesture in progress, while one is running. */
  let start: { x: number; y: number; time: number } | null = null;

  /*
   * `passive: true` on all listeners: the gesture is only read, never cancelled.
   * A non-passive listener on `touchstart` makes scrolling noticeably janky
   * on every phone.
   */
  o.listen(
    o.el,
    "touchstart",
    (event: TouchEvent) => {
      // More than one touch means zooming.
      if (event.touches.length !== 1) {
        start = null;
        return;
      }
      const touch = event.touches[0];
      // Respect the reader pane's own edges (and system back-swipe / Split View edges).
      const rect = o.el.getBoundingClientRect?.();
      const nearEdge =
        rect && rect.width > 0
          ? touch.clientX - rect.left < ELEMENT_EDGE_ZONE || rect.right - touch.clientX < ELEMENT_EDGE_ZONE
          : touch.clientX < ELEMENT_EDGE_ZONE || touch.clientX > o.windowWidth() - ELEMENT_EDGE_ZONE;
      if (nearEdge) {
        start = null;
        return;
      }
      // Keep non-edge touches from triggering Obsidian's mobile sidebar drawer swipe.
      event.stopPropagation();
      start = { x: touch.clientX, y: touch.clientY, time: Date.now() };
    },
    { passive: true },
  );

  o.listen(
    o.el,
    "touchmove",
    (event: TouchEvent) => {
      if (!start) return;
      if (event.touches.length !== 1) {
        start = null;
        return;
      }
      const touch = event.touches[0];
      if (Math.abs(touch.clientY - start.y) > SWIPE_MAX_DRIFT) {
        start = null;
      }
    },
    { passive: true },
  );

  o.listen(
    o.el,
    "touchend",
    (event: TouchEvent) => {
      const began = start;
      start = null;
      if (!began || event.changedTouches.length !== 1) return;

      // Anyone who selected text meant to highlight, not to turn the page —
      // and the selection menu may already be open.
      if (o.blocked()) return;

      const touch = event.changedTouches[0];
      const direction = readSwipe({
        dx: touch.clientX - began.x,
        dy: touch.clientY - began.y,
        durationMs: Date.now() - began.time,
      });
      if (direction) o.onSwipe(direction);
    },
    { passive: true },
  );

  // A phone call, an app switch: the gesture does not count as finished.
  o.listen(
    o.el,
    "touchcancel",
    () => {
      start = null;
    },
    { passive: true },
  );
}
