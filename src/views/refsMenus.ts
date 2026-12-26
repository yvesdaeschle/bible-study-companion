import { Platform } from "obsidian";
import type { ScriptureRef } from "../core/types";
import { selectionMenu, verseMenu, type PopoverEntry } from "../core/menus";
import { selectionQuote } from "./passage";

/**
 * The reader's verse menu and selection menu, for the passages of
 * „Bibelstellen in Notiz“. Taken out of `BibleRefsSidebarView` (C3); the
 * sidebar hands in what the menus may ask of it.
 */
export interface RefsMenuHost {
  win(): Window;
  showMenu(entries: PopoverEntry[], anchor: DOMRect, below?: boolean): void;
  /** Puts the study pane on the verse; resolves once it stands there. */
  focusVerse(chapter: number, verse: number): Promise<void>;
  pickMedium(): void;
  copyToClipboard(text: string, message: string): void;
}

/** One passage's verse: the menu a click on its number opens. */
export function showRefsVerseMenu(
  host: RefsMenuHost,
  reference: ScriptureRef & { startVerse: number },
  verseText: string | undefined,
  anchor: DOMRect,
): void {
  const { chapter, startVerse: verse } = reference;
  host.showMenu(
    verseMenu({
      reference,
      verseText,
      attachMedium: () =>
        void (async () => {
          await host.focusVerse(chapter, verse);
          host.pickMedium();
        })(),
      copyToClipboard: (text, message) => host.copyToClipboard(text, message),
    }),
    anchor,
  );
}

/** Where a selection lies: one row, one chapter, a verse or several. */
interface SelectedVerses {
  /** The `.bsc-refs-row` it lies in. */
  row: HTMLElement;
  chapter: number;
  first: number;
  last: number;
}

/**
 * The selection's place, or null when it is not within the verses of one
 * passage and one chapter — across two rows, in a header, outside the sidebar.
 */
export function selectedVerses(selection: Selection, root: HTMLElement): SelectedVerses | null {
  const verseEl = (node: Node | null) => {
    const element = node?.nodeType === Node.TEXT_NODE ? node.parentElement : (node as HTMLElement | null);
    const found = element?.closest?.<HTMLElement>(".bsc-refs-row .bsc-verse");
    return found && root.contains(found) ? found : null;
  };
  const start = verseEl(selection.anchorNode);
  const end = verseEl(selection.focusNode);
  if (!start || !end || start.closest(".bsc-refs-row") !== end.closest(".bsc-refs-row")) return null;
  if (start.dataset.chapter !== end.dataset.chapter) return null;
  const row = start.closest<HTMLElement>(".bsc-refs-row");
  if (!row) return null;
  return {
    row,
    chapter: Number(start.dataset.chapter),
    first: Math.min(Number(start.dataset.verse), Number(end.dataset.verse)),
    last: Math.max(Number(start.dataset.verse), Number(end.dataset.verse)),
  };
}

/** The selection menu, once per selection — like the reader's (see `readerMenus.ts`). */
export class RefsSelectionMenu {
  private last: string | null = null;

  /**
   * `place` finds the passage a selection lies in: its verses, its book, a key
   * that tells two passages apart, and the menu host for that passage.
   */
  check(
    selection: Selection | null | undefined,
    place: (selection: Selection) => { found: SelectedVerses; book: ScriptureRef["book"]; rowKey: string; host: RefsMenuHost } | null,
  ): void {
    if (!selection || selection.isCollapsed || !selection.toString().trim()) {
      // Selection cleared: the next one may open the same menu again.
      this.last = null;
      return;
    }
    const where = place(selection);
    if (!where) return;
    const { found, book, rowKey, host } = where;
    const { chapter, first, last } = found;
    const text = selectionQuote(selection, first !== last, found.row);
    if (!text) return;
    const signature = `${rowKey}:${chapter}:${first}-${last}:${text}`;
    if (signature === this.last) return;
    let anchor: DOMRect;
    try {
      anchor = selection.getRangeAt(0).getBoundingClientRect();
    } catch {
      return;
    }
    this.last = signature;
    const reference: ScriptureRef = { book, chapter, startVerse: first, endVerse: last };
    host.showMenu(
      selectionMenu({
        reference,
        selection: text,
        copyToClipboard: (quote, message) => host.copyToClipboard(quote, message),
      }),
      anchor,
      // On iPhone and iPad the system's own selection menu stands above the text.
      Platform.isMobile,
    );
  }
}
