import { setIcon } from "obsidian";
import type { HighlightColor } from "../core/types";
import { HIGHLIGHT_COLORS } from "../core/types";

/**
 * The floating toolbar of the three context menus.
 *
 * Deliberately one single bar for all three cases: in JW Library at most one
 * menu is ever open, and a shared blueprint necessarily keeps the look and
 * behaviour of the verse, selection and highlight menus identical.
 */

/*
 * Every choice closes the menu.
 *
 * Before, `hidePopover()` stood as the first line of every single entry —
 * fifteen times the same line, and one forgotten occurrence would have left a
 * menu sitting over the action it had just triggered. It closes *before* the
 * callback: some actions clear the text selection or open a modal, and neither
 * belongs behind a bar that is still visible.
 */

// What an entry is lives in `core/menus.ts` — that is also where it is
// decided which entries the three menus have. Here it is only built.
export type {
  PopoverAction,
  PopoverColors,
  PopoverDivider,
  PopoverEntry,
} from "../core/menus";
import type { PopoverEntry } from "../core/menus";

const COLOR_NAMES: Record<HighlightColor, string> = {
  gelb: "Gelb",
  gruen: "Grün",
  blau: "Blau",
  lila: "Lila",
  orange: "Orange",
  rot: "Rot",
};

let openPopover: HTMLElement | null = null;
let cleanup: (() => void) | null = null;

/** Closes the open menu, if there is one. */
export function hidePopover(): void {
  cleanup?.();
  cleanup = null;
  openPopover?.remove();
  openPopover = null;
}

export function isPopoverOpen(): boolean {
  return openPopover !== null;
}

/**
 * Shows a menu above the given rectangle.
 *
 * If the bar does not fit above, it flips below; at the screen edge it slides
 * back in rather than being clipped.
 *
 * `doc` is the document the anchor belongs to — not necessarily that of the
 * main view. Obsidian can be popped out into its own window; when the menu
 * hung permanently off `document.body` it appeared in the main window while
 * the click happened elsewhere. The coordinates come from that window too and
 * would be meaningless here.
 */
export function showPopover(
  entries: PopoverEntry[],
  anchor: DOMRect,
  doc: Document,
): void {
  hidePopover();

  const bar = doc.body.createDiv({ cls: "bsc-popover" });
  openPopover = bar;

  for (const entry of entries) {
    if (entry.kind === "divider") {
      bar.createDiv({ cls: "bsc-popover-divider" });
      continue;
    }

    if (entry.kind === "colors") {
      for (const color of HIGHLIGHT_COLORS) {
        const dot = bar.createEl("button", {
          cls: "bsc-popover-dot",
          attr: { "data-color": color, "aria-label": COLOR_NAMES[color] },
        });
        if (entry.active === color) dot.addClass("is-active");
        dot.onclick = (event) => {
          event.stopPropagation();
          hidePopover();
          entry.run(color);
        };
      }
      continue;
    }

    const button = bar.createEl("button", {
      cls: "bsc-popover-btn",
      attr: { "aria-label": entry.label },
    });
    if (entry.danger) button.addClass("is-danger");
    setIcon(button, entry.icon);
    button.onclick = (event) => {
      event.stopPropagation();
      hidePopover();
      entry.run();
    };
  }

  positioniere(bar, anchor, doc);

  // A click elsewhere, Escape or scrolling closes the menu.
  const beiKlick = (event: MouseEvent | TouchEvent) => {
    if (!bar.contains(event.target as Node)) hidePopover();
  };
  const beiTaste = (event: KeyboardEvent) => {
    if (event.key === "Escape") hidePopover();
  };
  const beiScroll = () => hidePopover();

  // Listen in the anchor's window, not the main one: that is where the click
  // that should close the menu happens.
  const win = doc.defaultView ?? window;

  // Only start listening on the next tick, otherwise the click that opened
  // the menu immediately closes it again.
  const registered = win.setTimeout(() => {
    doc.addEventListener("mousedown", beiKlick, true);
    // On the phone a tap arrives as a touch; a mouse event derived from it
    // reaches the page late or not at all.
    doc.addEventListener("touchstart", beiKlick, true);
    doc.addEventListener("keydown", beiTaste, true);
    win.addEventListener("scroll", beiScroll, true);
  }, 0);

  cleanup = () => {
    win.clearTimeout(registered);
    doc.removeEventListener("mousedown", beiKlick, true);
    doc.removeEventListener("touchstart", beiKlick, true);
    doc.removeEventListener("keydown", beiTaste, true);
    win.removeEventListener("scroll", beiScroll, true);
  };
}

function positioniere(bar: HTMLElement, anchor: DOMRect, doc: Document): void {
  const rect = bar.getBoundingClientRect();
  const margin = 8;
  const width = doc.defaultView?.innerWidth ?? window.innerWidth;

  let left = anchor.left + anchor.width / 2 - rect.width / 2;
  left = Math.max(margin, Math.min(left, width - rect.width - margin));

  let top = anchor.top - rect.height - 9;
  if (top < margin) top = anchor.bottom + 9;

  /*
   * Downwards was never checked.
   *
   * While the bar was 40 pixels tall this never showed: if it did not fit
   * above, there was room below the anchor either way. On the phone it now
   * carries two rows and 117 pixels, so in a short window the bottom row —
   * the colours — sat outside the viewport. Clipped is not merely ugly, it is
   * unusable.
   *
   * Horizontally it has always been pushed back in; the same happens here. If
   * the bar is taller than the window, the top edge wins: from there it is at
   * least reachable.
   */
  const height = doc.defaultView?.innerHeight ?? window.innerHeight;
  if (height > 0) top = Math.max(margin, Math.min(top, height - rect.height - margin));

  bar.style.left = `${Math.round(left)}px`;
  bar.style.top = `${Math.round(top)}px`;
}
