import type { App, Component } from "obsidian";

/**
 * Obsidians eigene Seitenvorschau für die Karten im Studienbereich.
 *
 * Die Karten zeigen Notiztitel und gerenderten Notizinhalt, und darin stehen
 * Wiki-Links. Über einem solchen Link zu schweben zeigte bisher nichts — nicht
 * weil die Vorschau fehlte, sondern weil Obsidian sie nur dort anbietet, wo
 * eine Ansicht sie ausdrücklich anfordert. Das Kernmodul „Seitenvorschau"
 * lauscht auf das Ereignis `hover-link`; wer es nicht auslöst, bekommt keine.
 *
 * Damit ist ein Griff weniger nötig: der Nachbarvers, auf den eine
 * Studiennotiz verweist, ist im Vorbeigehen zu sehen, ohne den Leser zu
 * verlassen und ohne ein Tab zu öffnen.
 *
 * Eigene Vorschaufenster zu build wäre hier der falsche Weg: die from Obsidian
 * folgt den Einstellungen des Nutzers (nur mit Strg, oder immer), kennt
 * Einbettungen und Überschriftenanker und wird gepflegt.
 */

/** Unter diesem Namen taucht die Quelle in den Einstellungen auf. */
export const HOVER_QUELLE = "bible-study-companion";

/**
 * Meldet ein Schweben bei Obsidian an.
 *
 * `hoverParent` hält das offene Vorschaufenster fest, damit es verschwindet,
 * wenn die Karte updated gezeichnet wird. Defensiv geprüft, weil `trigger` in den
 * Tests nicht nachgebildet ist — und weil eine fehlende Vorschau nie den
 * Aufbau des Studienbereichs verhindern darf.
 */
function notifyListeners(
  app: App,
  event: MouseEvent,
  target: HTMLElement,
  linktext: string,
  quellpfad: string,
  hoverParent: Component,
): void {
  if (typeof app.workspace?.trigger !== "function") return;
  app.workspace.trigger("hover-link", {
    event: event,
    source: HOVER_QUELLE,
    hoverParent,
    targetEl: target,
    linktext,
    sourcePath: quellpfad,
  });
}

/**
 * Hängt die Vorschau an einen ganzen Bereich — für gerenderten Notizinhalt.
 *
 * Ein einziger Zuhörer am Rahmen statt einer je Link: der Inhalt entsteht in
 * `MarkdownRenderer.render`, und wie viele Links darin stehen, weiss before
 * niemand.
 */
export function hoverVorschauImBereich(
  app: App,
  area: HTMLElement,
  quellpfad: string,
  hoverParent: Component,
): void {
  area.addEventListener("mouseover", (event: MouseEvent) => {
    const target = event.target as HTMLElement | null;
    const link = target?.closest<HTMLElement>("a.internal-link");
    if (!link || !area.contains(link)) return;

    // `data-href` trägt das Ziel, `href` nur den angezeigten Text — bei einem
    // Link mit Alias sind das zwei verschiedene Dinge.
    const linktext = link.getAttribute("data-href") ?? link.getAttribute("href");
    if (!linktext) return;

    notifyListeners(app, event, link, linktext, quellpfad, hoverParent);
  });
}

/**
 * Hängt die Vorschau an ein einzelnes Element — für Kartentitel.
 *
 * Der Titel einer Notizkarte ist kein Link, sondern ein `span` mit einem
 * Klickrückruf. Die Datei dahinter ist trotzdem bekannt, und über den Titel zu
 * schweben ist die naheliegende Art nachzusehen, was darin steht.
 */
export function hoverVorschauFuer(
  app: App,
  element: HTMLElement,
  linktext: string,
  quellpfad: string,
  hoverParent: Component,
): void {
  element.addEventListener("mouseover", (event: MouseEvent) => {
    notifyListeners(app, event, element, linktext, quellpfad, hoverParent);
  });
}
