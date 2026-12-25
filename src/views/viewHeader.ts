import { setIcon } from "obsidian";

/**
 * The header the study pane and the references view share: an icon, a small-caps
 * kicker with the view's name, and a title under it.
 *
 * The look is declared once, under the common class names below. Each view passes
 * the classes it had before and they stay on the same elements — its own rules
 * keep only what really differs (the box around the header) and whatever
 * already names those classes keeps finding them.
 */

interface ViewHeaderClasses {
  root: string;
  icon: string;
  labels: string;
  kicker: string;
  title: string;
}

interface ViewHeaderOptions {
  /** Name of the icon in Obsidian's set. */
  icon: string;
  /** The view's name. */
  kicker: string;
  title: string;
  /** Shown when the pointer rests on the title. */
  tooltip?: string;
  /** The view's own class for each part, added next to the common one. */
  classes: ViewHeaderClasses;
}

export function drawViewHeader(
  parent: HTMLElement,
  options: ViewHeaderOptions,
): { header: HTMLElement; titleEl: HTMLElement; labels: HTMLElement } {
  const { classes } = options;
  const header = parent.createDiv({ cls: `bsc-view-head ${classes.root}` });
  setIcon(header.createSpan({ cls: `bsc-view-head-icon ${classes.icon}` }), options.icon);
  const labels = header.createDiv({ cls: `bsc-view-head-labels ${classes.labels}` });
  labels.createDiv({ cls: `bsc-view-head-kicker ${classes.kicker}`, text: options.kicker });
  // The pane's heading, level 2 above its sections' level 3.
  const titleEl = labels.createDiv({
    cls: `bsc-view-head-title ${classes.title}`,
    text: options.title,
    attr: { role: "heading", "aria-level": "2", ...(options.tooltip ? { title: options.tooltip } : {}) },
  });
  return { header, titleEl, labels };
}
