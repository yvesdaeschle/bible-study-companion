import { setIcon } from "obsidian";
import type { HighlightColor } from "../core/types";
import { HIGHLIGHT_COLORS } from "../core/types";

/**
 * Die schwebende Werkzeugleiste der drei Kontextmenüs.
 *
 * Bewusst eine einzige Leiste für alle drei Fälle: In der JW Library ist
 * immer höchstens ein Menü offen, und ein gemeinsamer Bauplan hält Aussehen
 * und Verhalten von Vers-, Auswahl- und Markierungsmenü zwangsläufig gleich.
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
 * `dokument` ist das Dokument, zu dem der Anker gehört — nicht zwangsläufig
 * das der Hauptansicht. Obsidian lässt sich in ein eigenes Fenster
 * ausklappen; hing das Menü fest an `document.body`, erschien es dann im
 * Hauptfenster, während geklickt wurde. Auch die Koordinaten stammen aus
 * jenem Fenster und wären hier sinnlos.
 */
export function showPopover(
  eintraege: PopoverEntry[],
  anker: DOMRect,
  dokument: Document,
): void {
  hidePopover();

  const leiste = dokument.body.createDiv({ cls: "bsc-popover" });
  offenesPopover = leiste;

  for (const eintrag of eintraege) {
    if (eintrag.kind === "divider") {
      leiste.createDiv({ cls: "bsc-popover-divider" });
      continue;
    }

    if (eintrag.kind === "colors") {
      for (const farbe of HIGHLIGHT_COLORS) {
        const punkt = leiste.createEl("button", {
          cls: "bsc-popover-dot",
          attr: { "data-color": farbe, "aria-label": FARBNAMEN[farbe] },
        });
        if (eintrag.active === farbe) punkt.addClass("is-active");
        punkt.onclick = (ereignis) => {
          ereignis.stopPropagation();
          hidePopover();
          eintrag.run(farbe);
        };
      }
      continue;
    }

    const knopf = leiste.createEl("button", {
      cls: "bsc-popover-btn",
      attr: { "aria-label": eintrag.label },
    });
    if (eintrag.danger) knopf.addClass("is-danger");
    setIcon(knopf, eintrag.icon);
    knopf.onclick = (ereignis) => {
      ereignis.stopPropagation();
      hidePopover();
      eintrag.run();
    };
  }

  positioniere(leiste, anker, dokument);

  // Ein Klick woanders, Escape oder Scrollen schliesst das Menü.
  const beiKlick = (ereignis: MouseEvent | TouchEvent) => {
    if (!leiste.contains(ereignis.target as Node)) hidePopover();
  };
  const beiTaste = (ereignis: KeyboardEvent) => {
    if (ereignis.key === "Escape") hidePopover();
  };
  const beiScroll = () => hidePopover();

  // Zuhören im Fenster des Ankers, nicht im Hauptfenster: dort geschieht der
  // Klick, der das Menü wieder schliessen soll.
  const fenster = dokument.defaultView ?? window;

  // Erst im nächsten Zyklus lauschen, sonst schliesst der Klick, der das
  // Menü geöffnet hat, es sofort wieder.
  const angemeldet = fenster.setTimeout(() => {
    dokument.addEventListener("mousedown", beiKlick, true);
    // Auf dem Telefon kommt der Tipp als Berührung; ein Mausereignis daraus
    // bekommt die Seite erst spät oder gar nicht.
    dokument.addEventListener("touchstart", beiKlick, true);
    dokument.addEventListener("keydown", beiTaste, true);
    fenster.addEventListener("scroll", beiScroll, true);
  }, 0);

  aufraeumen = () => {
    fenster.clearTimeout(angemeldet);
    dokument.removeEventListener("mousedown", beiKlick, true);
    dokument.removeEventListener("touchstart", beiKlick, true);
    dokument.removeEventListener("keydown", beiTaste, true);
    fenster.removeEventListener("scroll", beiScroll, true);
  };
}

function positioniere(leiste: HTMLElement, anker: DOMRect, dokument: Document): void {
  const masse = leiste.getBoundingClientRect();
  const rand = 8;
  const breite = dokument.defaultView?.innerWidth ?? window.innerWidth;

  let links = anker.left + anker.width / 2 - masse.width / 2;
  links = Math.max(rand, Math.min(links, breite - masse.width - rand));

  let oben = anker.top - masse.height - 9;
  if (oben < rand) oben = anker.bottom + 9;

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
  const hoehe = dokument.defaultView?.innerHeight ?? window.innerHeight;
  if (hoehe > 0) oben = Math.max(rand, Math.min(oben, hoehe - masse.height - rand));

  leiste.style.left = `${Math.round(links)}px`;
  leiste.style.top = `${Math.round(oben)}px`;
}
