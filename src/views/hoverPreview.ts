import type { App, Component } from "obsidian";

/**
 * Obsidian's own page preview for the cards in the study pane.
 *
 * The cards show note titles and rendered note content, and wiki links sit
 * inside them. Hovering such a link used to show nothing — not because the
 * preview was missing, but because Obsidian only offers it where a view asks
 * for it explicitly. The core "Page preview" module listens for the
 * `hover-link` event; anyone who does not fire it gets none.
 *
 * That saves a step: the neighbouring verse a study note points at can be seen
 * in passing, without leaving the reader and without opening a tab.
 *
 * Building our own preview popovers would be the wrong route here: Obsidian's
 * follows the user's settings (only with Ctrl, or always), understands embeds
 * and heading anchors, and is maintained.
 */

/** The name the source appears under in the settings. */
export const HOVER_SOURCE = "bible-study-companion";

/**
 * Reports a hover to Obsidian.
 *
 * `hoverParent` holds on to the open popover so it disappears when the card is
 * redrawn. Checked defensively, because `trigger` is not modelled in the tests
 * — and because a missing preview must never prevent the study pane from
 * building.
 */
function notifyListeners(
  app: App,
  event: MouseEvent,
  target: HTMLElement,
  linktext: string,
  sourcePath: string,
  hoverParent: Component,
): void {
  if (typeof app.workspace?.trigger !== "function") return;
  app.workspace.trigger("hover-link", {
    event: event,
    source: HOVER_SOURCE,
    hoverParent,
    targetEl: target,
    linktext,
    sourcePath: sourcePath,
  });
}

/**
 * Attaches the preview to a whole area — for rendered note content.
 *
 * One listener on the frame rather than one per link: the content is produced
 * by `MarkdownRenderer.render`, and nobody knows in advance how many links are
 * in it.
 */
export function hoverPreviewInArea(
  app: App,
  area: HTMLElement,
  sourcePath: string,
  hoverParent: Component,
): void {
  area.addEventListener("mouseover", (event: MouseEvent) => {
    const target = event.target as HTMLElement | null;
    const link = target?.closest<HTMLElement>("a.internal-link");
    if (!link || !area.contains(link)) return;

    // `data-href` carries the target, `href` only the displayed text — for a
    // link with an alias those are two different things.
    const linktext = link.getAttribute("data-href") ?? link.getAttribute("href");
    if (!linktext) return;

    notifyListeners(app, event, link, linktext, sourcePath, hoverParent);
  });
}

/**
 * Attaches the preview to a single element — for card titles.
 *
 * A note card's title is not a link but a `span` with a click callback. The
 * file behind it is known all the same, and hovering the title is the obvious
 * way to look at what is in it.
 */
export function hoverPreviewFor(
  app: App,
  element: HTMLElement,
  linktext: string,
  sourcePath: string,
  hoverParent: Component,
): void {
  element.addEventListener("mouseover", (event: MouseEvent) => {
    notifyListeners(app, event, element, linktext, sourcePath, hoverParent);
  });
}
