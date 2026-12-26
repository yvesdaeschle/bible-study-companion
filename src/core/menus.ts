import type { ScriptureRef } from "./types";
import { formatRef } from "./referenceParser";
import { buildLink } from "./insertBuilders";

/**
 * What the two context menus offer.
 *
 * *Which* entries a menu has, in what order and what text comes out when
 * copying — those are decisions. They used to sit in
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
  /** A visible word beside the symbol, for the actions people look for by name. */
  text?: string;
  /** In an overflow menu: entries of another group stand apart, behind a separator. */
  group?: string;
  run: () => void;
}

export interface PopoverOverflow {
  kind: "overflow";
  icon?: string;
  label: string;
  /** A visible word beside the symbol — what the entries behind it are for. */
  text?: string;
  actions: PopoverAction[];
}

export type PopoverEntry = PopoverAction | PopoverOverflow;

// --------------------------------------------------------------- Menü 1

/** Click on the verse number — and the study pane's "…", which shows the same entries. */
interface VerseMenu {
  reference: ScriptureRef;
  /** Plain text of the verse for citation formatting. */
  verseText?: string;
  copyQuoteCmd?(): void;
  attachMedium(): void;
  /** Receives the finished text and the notice to show afterwards. */
  copyToClipboard(text: string, message: string): void;
}

export function verseMenu(m: VerseMenu): PopoverEntry[] {
  // The same link the quick-insert modal inserts. The anchor points at the
  // first verse, the display text at the short form.
  const link = buildLink(m.reference);

  return [
    {
      kind: "icon",
      icon: "copy",
      label: "Mit Quellenangabe kopieren",
      run: () => {
        if (m.copyQuoteCmd) {
          m.copyQuoteCmd();
        } else if (m.verseText) {
          const isRange =
            m.reference.startVerse !== null &&
            ((m.reference.ranges?.length ?? 0) > 1 ||
              (m.reference.endChapter !== undefined && m.reference.endChapter > m.reference.chapter) ||
              (m.reference.endVerse !== null && m.reference.endVerse > m.reference.startVerse));
          const notice =
            m.reference.startVerse === null || isRange
              ? `${formatRef(m.reference)} mit Quellenangabe kopiert.`
              : `Vers ${m.reference.startVerse} mit Quellenangabe kopiert.`;
          m.copyToClipboard(quoteWithSource(m.verseText, m.reference), notice);
        } else {
          m.copyToClipboard(
            formatRef(m.reference),
            `Kopiert: ${formatRef(m.reference)}`,
          );
        }
      },
    },
    {
      kind: "overflow",
      icon: "more-horizontal",
      label: "Mehr: Datei anhängen, Link kopieren",
      text: "Mehr",
      actions: [
        {
          kind: "icon",
          icon: "paperclip",
          label: "Datei oder Bild anhängen",
          group: "more",
          run: () => m.attachMedium(),
        },
        {
          kind: "icon",
          icon: "link",
          label: "Link kopieren",
          group: "more",
          run: () => m.copyToClipboard(link, `Kopiert: ${link}`),
        },
      ],
    },
  ];
}

// --------------------------------------------------------------- Menü 2

/** Text selected inside the verse. */
interface SelectionMenu {
  reference: ScriptureRef;
  /** The selected plain text, already stripped of whitespace. */
  selection: string;
  copyToClipboard(text: string, message: string): void;
}

/** A quote with its source, as it belongs in someone else's note. */
export function quoteWithSource(
  selection: string,
  reference: ScriptureRef,
): string {
  return `„${selection}“ — ${formatRef(reference)}`;
}

export function selectionMenu(m: SelectionMenu): PopoverEntry[] {
  return [
    {
      kind: "icon",
      icon: "copy",
      label: "Mit Quellenangabe kopieren",
      run: () =>
        m.copyToClipboard(
          quoteWithSource(m.selection, m.reference),
          "Mit Quellenangabe kopiert.",
        ),
    },
  ];
}
