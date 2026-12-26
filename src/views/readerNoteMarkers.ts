import { Menu, setIcon } from "obsidian";
import { studyBadgeLabel } from "../core/uiNames";

/**
 * The note-count markers in the reader's left margin. Taken out of
 * `BibleReaderView` (C3): the view measures where each marked verse number
 * sits (one batch of reads), this draws (one batch of writes).
 */

export interface MarkedVerse {
  verseNumber: number;
  /** Mentions count. */
  count: number;
  /** The verse number's top, relative to the chapter. */
  baseTop: number;
}

interface MarkerActions {
  verseNumber(verse: number): HTMLElement | undefined;
  allVerseNumbers(): Iterable<HTMLElement>;
  /** The verse lights while its marker is pointed at or focused. */
  enter(verse: number): void;
  leave(verse: number): void;
  /** Optional group highlight for shared-line markers covering several verses. */
  enterMany?(verses: readonly number[]): void;
  leaveMany?(verses: readonly number[]): void;
  /** Shows the verse's study material. */
  open(verse: number): void;
}

/**
 * One marker per line, not per verse. In flowing text two short verses can
 * begin on the same line; their markers got the same `top` and the second
 * covered the first, so a verse with notes showed nothing in the margin.
 * Verses whose numbers sit within a few pixels of each other share a line.
 */
export function groupByLine(marked: readonly MarkedVerse[]): MarkedVerse[][] {
  const lines: MarkedVerse[][] = [];
  for (const entry of marked) {
    const line = lines[lines.length - 1];
    if (line && Math.abs(entry.baseTop - line[0].baseTop) < 4) line.push(entry);
    else lines.push([entry]);
  }
  return lines;
}

/** Empties the gutter and draws one marker per line. */
export function drawNoteMarkers(gutter: HTMLElement, lines: readonly MarkedVerse[][], actions: MarkerActions): void {
  for (const numEl of actions.allVerseNumbers()) numEl.removeClass("shares-marker");
  gutter.empty();
  for (const line of lines) {
    /*
     * Positioned once at the first verse number's measured top and
     * right-aligned against the text edge (see `.bsc-note-gutter`). The
     * margin holds nothing but this marker.
     */
    const cell = gutter.createDiv({ cls: "bsc-gutter-cell" });
    cell.style.top = `${line[0].baseTop}px`;
    // Only a shared line needs to say which verses its marker means; on a line
    // with one marked verse the dotted numbers would just be noise in the text.
    if (line.length > 1) {
      for (const entry of line) actions.verseNumber(entry.verseNumber)?.addClass("shares-marker");
    }
    const total = line.reduce((sum, entry) => sum + entry.count, 0);
    const label =
      line.length === 1
        ? studyBadgeLabel(total)
        : `${line.map((entry) => `Vers ${entry.verseNumber}`).join(", ")}: ${studyBadgeLabel(total)}`;
    const marker = cell.createEl("button", {
      cls: "bsc-verse-badge is-mentions-only",
      attr: {
        "aria-label": label,
        "data-verse": String(line[0].verseNumber),
      },
    });
    setIcon(marker.createSpan(), "link");
    marker.createSpan({ text: String(total) });
    // The verse(s) light while the pointer or keyboard focus sits on the marker.
    const verses = line.map((entry) => entry.verseNumber);
    const enterAll = () => {
      if (actions.enterMany) actions.enterMany(verses);
      else for (const v of verses) actions.enter(v);
    };
    const leaveAll = () => {
      if (actions.leaveMany) actions.leaveMany(verses);
      else for (const v of verses) actions.leave(v);
    };
    marker.addEventListener("mouseenter", enterAll);
    marker.addEventListener("mouseleave", leaveAll);
    marker.addEventListener("focus", enterAll);
    marker.addEventListener("blur", leaveAll);
    marker.onclick = (event: MouseEvent) => {
      event.stopPropagation();
      if (line.length === 1) {
        actions.open(line[0].verseNumber);
        return;
      }
      const menu = new Menu();
      for (const entry of line) {
        menu.addItem((item) => {
          item.setTitle(`Vers ${entry.verseNumber} · ${studyBadgeLabel(entry.count).replace(/ anzeigen$/, "")}`);
          item.setIcon("link");
          item.onClick(() => actions.open(entry.verseNumber));
        });
      }
      if (event.clientX || event.clientY) menu.showAtMouseEvent(event);
      else {
        const rect = marker.getBoundingClientRect();
        menu.showAtPosition({ x: rect.left, y: rect.bottom + 4 }, marker.ownerDocument);
      }
    };
  }
}
