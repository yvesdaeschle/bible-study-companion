import { setIcon } from "obsidian";
import type { HighlightColor } from "../core/types";
import { HIGHLIGHT_COLORS } from "../core/types";

/**
 * Die schwebende Werkzeugleiste der drei Kontextmenüs.
 *
 * Bewusst eine einzige Leiste für alle drei Fälle: In der JW Library ist
 * immer höchstens ein Menü offen, und ein gemeinsamer Bauplan hält Aussehen
 * und Verhalten from Vers-, Auswahl- und Markierungsmenü zwangsläufig gleich.
 */

/*
 * Jede Auswahl schliesst das Menü.
 *
 * Vorher stand `hidePopover()` als erste Zeile in jedem einzelnen Eintrag —
 * fünfzehnmal dieselbe Zeile, und ein vergessenes Vorkommen hätte ein Menü
 * über der Aktion stehen lassen, die es gerade ausgelöst hat. Geschlossen wird
 * *vor* dem Rückruf: einige Aktionen räumen die Textauswahl ab oder öffnen ein
 * Modal, und beides gehört nicht hinter eine noch sichtbare Leiste.
 */

// Was ein Eintrag ist, steht in `core/menus.ts` — dort wird auch entschieden,
// welche Einträge die drei Menüs haben. Hier wird nur gebaut.
export type {
  PopoverAction,
  PopoverColors,
  PopoverDivider,
  PopoverEntry,
} from "../core/menus";
import type { PopoverEntry } from "../core/menus";

const FARBNAMEN: Record<HighlightColor, string> = {
  gelb: "Gelb",
  gruen: "Grün",
  blau: "Blau",
  lila: "Lila",
  orange: "Orange",
  rot: "Rot",
};

let offenesPopover: HTMLElement | null = null;
let aufraeumen: (() => void) | null = null;

/** Schliesst das offene Menü, falls es eines gibt. */
export function hidePopover(): void {
  aufraeumen?.();
  aufraeumen = null;
  offenesPopover?.remove();
  offenesPopover = null;
}

export function isPopoverOpen(): boolean {
  return offenesPopover !== null;
}

/**
 * Zeigt ein Menü über dem angegebenen Bereich.
 *
 * Passt die Leiste nicht darüber, klappt sie darunter; am Bildschirmrand
 * rutscht sie hinein, statt abgeschnitten zu werden.
 *
 * `doc` ist das Dokument, zu dem der Anker gehört — nicht zwangsläufig
 * das der Hauptansicht. Obsidian lässt sich in ein eigenes Fenster
 * ausklappen; hing das Menü fest an `document.body`, erschien es dann im
 * Hauptfenster, während geklickt wurde. Auch die Koordinaten stammen aus
 * jenem Fenster und wären hier sinnlos.
 */
export function showPopover(
  eintraege: PopoverEntry[],
  anchor: DOMRect,
  doc: Document,
): void {
  hidePopover();

  const leiste = doc.body.createDiv({ cls: "bsc-popover" });
  offenesPopover = leiste;

  for (const entry of eintraege) {
    if (entry.kind === "divider") {
      leiste.createDiv({ cls: "bsc-popover-divider" });
      continue;
    }

    if (entry.kind === "colors") {
      for (const color of HIGHLIGHT_COLORS) {
        const dot = leiste.createEl("button", {
          cls: "bsc-popover-dot",
          attr: { "data-color": color, "aria-label": FARBNAMEN[color] },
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

    const button = leiste.createEl("button", {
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

  positioniere(leiste, anchor, doc);

  // Ein Klick woanders, Escape oder Scrollen schliesst das Menü.
  const beiKlick = (event: MouseEvent | TouchEvent) => {
    if (!leiste.contains(event.target as Node)) hidePopover();
  };
  const beiTaste = (event: KeyboardEvent) => {
    if (event.key === "Escape") hidePopover();
  };
  const beiScroll = () => hidePopover();

  // Zuhören im Fenster des Ankers, nicht im Hauptfenster: dort geschieht der
  // Klick, der das Menü wieder schliessen soll.
  const win = doc.defaultView ?? window;

  // Erst im nächsten Zyklus lauschen, sonst schliesst der Klick, der das
  // Menü geöffnet hat, es sofort wieder.
  const angemeldet = win.setTimeout(() => {
    doc.addEventListener("mousedown", beiKlick, true);
    // Auf dem Telefon kommt der Tipp als Berührung; ein Mausereignis daraus
    // bekommt die Seite erst spät oder gar nicht.
    doc.addEventListener("touchstart", beiKlick, true);
    doc.addEventListener("keydown", beiTaste, true);
    win.addEventListener("scroll", beiScroll, true);
  }, 0);

  aufraeumen = () => {
    win.clearTimeout(angemeldet);
    doc.removeEventListener("mousedown", beiKlick, true);
    doc.removeEventListener("touchstart", beiKlick, true);
    doc.removeEventListener("keydown", beiTaste, true);
    win.removeEventListener("scroll", beiScroll, true);
  };
}

function positioniere(leiste: HTMLElement, anchor: DOMRect, doc: Document): void {
  const rect = leiste.getBoundingClientRect();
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

  leiste.style.left = `${Math.round(left)}px`;
  leiste.style.top = `${Math.round(top)}px`;
}
