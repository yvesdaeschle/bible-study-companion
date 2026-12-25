/**
 * How wide „Persönliches Studium“ may be beside the Bible text.
 *
 * The pane used to be fixed at 330 pixels. On a wide screen that left the
 * notes cramped next to a text column with room to spare; now its edge can be
 * dragged. The limits live here, apart from the view, so that the settings
 * merge and the drag handle apply the same ones.
 */

export const STUDY_WIDTH_DEFAULT = 330;
export const STUDY_WIDTH_MIN = 240;
export const STUDY_WIDTH_MAX = 720;

/** One arrow-key press on the handle. */
export const STUDY_WIDTH_STEP = 24;

/**
 * What the Bible text keeps beside the pane.
 *
 * Below 650 pixels the reader switches to tabs anyway; this only has to stop
 * the pane from squeezing the text into a strip before that.
 */
export const TEXT_MIN_WIDTH = 280;

/**
 * A wanted width, brought within the limits.
 *
 * `splitWidth` is the width the text and the pane share. Without it only the
 * fixed limits apply — that is the case when settings are loaded and no view
 * exists yet. When the split is too narrow for both minimums, the pane keeps
 * its own.
 */
export function clampStudyWidth(wanted: number, splitWidth?: number): number {
  if (!Number.isFinite(wanted)) return STUDY_WIDTH_DEFAULT;
  const roomLeft =
    splitWidth === undefined || !Number.isFinite(splitWidth)
      ? STUDY_WIDTH_MAX
      : Math.min(STUDY_WIDTH_MAX, splitWidth - TEXT_MIN_WIDTH);
  const upper = Math.max(STUDY_WIDTH_MIN, roomLeft);
  return Math.round(Math.min(upper, Math.max(STUDY_WIDTH_MIN, wanted)));
}

/**
 * The width while dragging: from the pointer to the right edge of the split.
 *
 * The pane sits on the right, so dragging its edge to the left makes it wider.
 */
export function studyWidthAtPointer(pointerX: number, splitRight: number, splitWidth: number): number {
  return clampStudyWidth(splitRight - pointerX, splitWidth);
}
