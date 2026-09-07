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

export interface PopoverAction {
  kind: "icon";
  icon: string;
  label: string;
  danger?: boolean;
  run: () => void;
}

export interface PopoverColors {
  kind: "colors";
  active?: HighlightColor;
  run: (farbe: HighlightColor) => void;
}

export interface PopoverDivider {
  kind: "divider";
}

export type PopoverEntry = PopoverAction | PopoverColors | PopoverDivider;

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
 */
export function showPopover(eintraege: PopoverEntry[], anker: DOMRect): void {
  hidePopover();

  const leiste = document.body.createDiv({ cls: "bsc-popover" });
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
      eintrag.run();
    };
  }

  positioniere(leiste, anker);

  // Ein Klick woanders, Escape oder Scrollen schliesst das Menü.
  const beiKlick = (ereignis: MouseEvent) => {
    if (!leiste.contains(ereignis.target as Node)) hidePopover();
  };
  const beiTaste = (ereignis: KeyboardEvent) => {
    if (ereignis.key === "Escape") hidePopover();
  };
  const beiScroll = () => hidePopover();

  // Erst im nächsten Zyklus lauschen, sonst schliesst der Klick, der das
  // Menü geöffnet hat, es sofort wieder.
  const angemeldet = window.setTimeout(() => {
    document.addEventListener("mousedown", beiKlick, true);
    document.addEventListener("keydown", beiTaste, true);
    window.addEventListener("scroll", beiScroll, true);
  }, 0);

  aufraeumen = () => {
    window.clearTimeout(angemeldet);
    document.removeEventListener("mousedown", beiKlick, true);
    document.removeEventListener("keydown", beiTaste, true);
    window.removeEventListener("scroll", beiScroll, true);
  };
}

function positioniere(leiste: HTMLElement, anker: DOMRect): void {
  const masse = leiste.getBoundingClientRect();
  const rand = 8;

  let links = anker.left + anker.width / 2 - masse.width / 2;
  links = Math.max(rand, Math.min(links, window.innerWidth - masse.width - rand));

  let oben = anker.top - masse.height - 9;
  if (oben < rand) oben = anker.bottom + 9;

  leiste.style.left = `${Math.round(links)}px`;
  leiste.style.top = `${Math.round(oben)}px`;
}
