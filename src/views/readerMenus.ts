import { Platform } from "obsidian";
import type { ScriptureRef } from "../core/types";
import { selectionMenu, verseMenu, type PopoverEntry } from "../core/menus";
import { selectionQuote } from "./passage";

/**
 * The reader's two menus: the verse menu (a click on the verse number, `v`)
 * and the menu over a text selection. Taken out of `BibleReaderView` (C3);
 * the view hands in what they may ask of it.
 */
export interface ReaderMenuHost {
  win(): Window;
  /** The chapter's text, where the layout may have broken a selection's lines. */
  body(): HTMLElement;
  showMenu(entries: PopoverEntry[], anchor: DOMRect, label?: string, below?: boolean): void;
  /** The verse a selection boundary lies in — `null` outside every verse, e.g. in a superscription. */
  verseAt(node: Node | null): number | null;
  reference(first: number, last?: number): ScriptureRef;
  plainTextOf(verse: number): string | null;
  setActiveVerse(verse: number): void;
  copyCitation(verse: number): void;
  attachMedium(verse: number): void;
  copyToClipboard(text: string, message: string): void;
}

export function showVerseMenu(host: ReaderMenuHost, verseNumber: number, anchor: DOMRect): void {
  host.showMenu(
    verseMenu({
      reference: host.reference(verseNumber),
      verseText: host.plainTextOf(verseNumber) ?? "",
      copyQuoteCmd: () => host.copyCitation(verseNumber),
      attachMedium: () => {
        host.setActiveVerse(verseNumber);
        host.attachMedium(verseNumber);
      },
      copyToClipboard: (text, message) => host.copyToClipboard(text, message),
    }),
    anchor,
  );
}

/**
 * The menu over a text selection, offered once per selection.
 *
 * On the desktop two routes report — `mouseup` and the debounced
 * `selectionchange` — and without remembering the last selection the second
 * one rebuilt the menu straight away. It would look like a flicker.
 */
export class SelectionMenu {
  private last: string | null = null;

  check(host: ReaderMenuHost): void {
    const selection = host.win().getSelection();
    if (!selection || selection.isCollapsed || !selection.toString().trim()) {
      // Selection cleared: the next one may open the same menu again.
      this.last = null;
      return;
    }

    // Within one verse or across several of this chapter; not from a superscription.
    const anchorVerse = host.verseAt(selection.anchorNode);
    const focusVerse = host.verseAt(selection.focusNode);
    if (anchorVerse === null || focusVerse === null) return;
    const first = Math.min(anchorVerse, focusVerse);
    const last = Math.max(anchorVerse, focusVerse);

    // The layout may have put a line break between the words; a note or a quote wants none.
    const text = selectionQuote(selection, first !== last, host.body());
    if (!text) return;

    /*
     * Once per selection — open or not. The mouse release that follows a click
     * *beside* the menu calls this again while the selection is still there
     * (much of the page cannot take a selection, so the click does not clear
     * it), and asking only whether the menu is open brought it straight back
     * after it had been dismissed.
     */
    const signature = `${first}-${last}:${text}`;
    if (signature === this.last) return;

    let anchor: DOMRect;
    try {
      anchor = selection.getRangeAt(0).getBoundingClientRect();
    } catch {
      return;
    }
    this.last = signature;

    host.setActiveVerse(first);

    host.showMenu(
      selectionMenu({
        reference: host.reference(first, last),
        selection: text,
        copyToClipboard: (quoteText, message) => host.copyToClipboard(quoteText, message),
      }),
      anchor,
      "Auswahl",
      // On iPhone and iPad the system's own selection menu stands above the text.
      Platform.isMobile,
    );
  }
}
