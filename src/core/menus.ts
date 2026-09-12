import type { HighlightColor, ScriptureRef } from "./types";
import type { LanguageCode } from "./languageService";
import { formatRef } from "./referenceParser";
import { jwLibraryUrl, wolUrl, translationLabel } from "./languageService";
import { buildLink } from "./insertBuilders";

/**
 * What the three context menus offer.
 *
 * *Which* entries a menu has, in what order, which of them is dangerous and
 * what text comes out when copying — those are decisions. They used to sit in
 * the middle of `BibleReaderView` between drawing the chapter and writing to
 * the file, and no test had ever looked at them, even though the entire write
 * path runs through them.
 *
 * This is possible because a menu entry does not *do* anything: it carries a
 * callback the caller supplies. Building the bar stays in `ui/Popover.ts`,
 * running it stays in the view.
 */

export interface PopoverAction {
  kind: "icon";
  icon: string;
  label: string;
  danger?: boolean;
  run: () => void;
}

export interface PopoverColors {
  kind: "colors";
  /** The colour marked as active. */
  active?: HighlightColor;
  run: (color: HighlightColor) => void;
}

export interface PopoverDivider {
  kind: "divider";
}

export type PopoverEntry = PopoverAction | PopoverColors | PopoverDivider;

// --------------------------------------------------------------- Menü 1

/** Click on the verse number. */
export interface VerseMenu {
  reference: ScriptureRef;
  language: LanguageCode;
  createNoteCmd(): void;
  attachMedium(): void;
  openExternal(url: string): void;
  /** Receives the finished text and the notice to show afterwards. */
  copyToClipboard(text: string, message: string): void;
  /** Highlights the whole verse — the caller asks first if anything would be lost. */
  colorVerse(color: HighlightColor): void;
}

export function verseMenu(m: VerseMenu): PopoverEntry[] {
  // The same link the quick-insert modal inserts. The anchor points at the
  // first verse, the display text at the short form.
  const link = buildLink(m.reference);

  return [
    {
      kind: "icon",
      icon: "notebook-pen",
      label: "Notiz zum Vers",
      run: () => m.createNoteCmd(),
    },
    {
      kind: "icon",
      icon: "paperclip",
      label: "Datei oder Bild anhängen",
      run: () => m.attachMedium(),
    },
    {
      kind: "icon",
      icon: "smartphone",
      label: "In JW Library öffnen",
      run: () => m.openExternal(jwLibraryUrl(m.reference, m.language)),
    },
    {
      kind: "icon",
      icon: "globe",
      label: "Auf wol.jw.org öffnen",
      run: () => m.openExternal(wolUrl(m.reference, m.language)),
    },
    {
      kind: "icon",
      icon: "link",
      label: "Link kopieren",
      run: () => m.copyToClipboard(link, `Kopiert: ${link}`),
    },
    { kind: "divider" },
    { kind: "colors", run: (color) => m.colorVerse(color) },
  ];
}

// --------------------------------------------------------------- Menü 2

/** Text selected inside the verse. */
export interface SelectionMenu {
  reference: ScriptureRef;
  language: LanguageCode;
  /** The selected plain text, already stripped of whitespace. */
  selection: string;
  colorSelection(color: HighlightColor): void;
  noteFromSelection(): void;
  copyToClipboard(text: string, message: string): void;
}

/** A quote with its source, as it belongs in someone else's note. */
export function quoteWithSource(
  selection: string,
  reference: ScriptureRef,
  language: LanguageCode,
): string {
  return `„${selection}“ — ${formatRef(reference)} (${translationLabel(language)})`;
}

export function selectionMenu(m: SelectionMenu): PopoverEntry[] {
  return [
    // Colours first: highlighting is almost always what you want with a
    // selection. The rest sits behind the divider.
    { kind: "colors", run: (color) => m.colorSelection(color) },
    { kind: "divider" },
    {
      kind: "icon",
      icon: "notebook-pen",
      label: "Notiz aus Auswahl",
      run: () => m.noteFromSelection(),
    },
    {
      kind: "icon",
      icon: "copy",
      label: "Mit Quellenangabe kopieren",
      run: () =>
        m.copyToClipboard(
          quoteWithSource(m.selection, m.reference, m.language),
          "Mit Quellenangabe kopiert.",
        ),
    },
  ];
}

// --------------------------------------------------------------- Menü 3

/** Click on an existing highlight. */
export interface HighlightMenu {
  /** The colour the highlight currently has — it gets the ring. */
  currentColor: HighlightColor;
  setHighlightColor(color: HighlightColor): void;
  noteForHighlight(): void;
  removeHighlightCb(): void;
}

export function highlightMenu(m: HighlightMenu): PopoverEntry[] {
  return [
    {
      kind: "colors",
      active: m.currentColor,
      // The same colour again is not a change — and a write with no change
      // would be one write too many into a Bible file.
      run: (color) => {
        if (color !== m.currentColor) m.setHighlightColor(color);
      },
    },
    { kind: "divider" },
    {
      kind: "icon",
      icon: "notebook-pen",
      label: "Notiz zur Markierung",
      run: () => m.noteForHighlight(),
    },
    {
      kind: "icon",
      icon: "trash-2",
      label: "Markierung entfernen",
      danger: true,
      run: () => m.removeHighlightCb(),
    },
  ];
}
