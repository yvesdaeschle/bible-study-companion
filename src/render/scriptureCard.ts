import { Notice, setIcon } from "obsidian";
import type { ScriptureEmbedVM } from "../core/embedViewModel";
import type { BibleStudySettings } from "../core/settings";
import type { ScriptureRef } from "../core/types";
import { chapterPath } from "../core/pathResolver";

/**
 * Die Scripture-Karte als DOM.
 *
 * Bewusst eine einzige Stelle: Die Karte entsteht an zwei Orten — im
 * Markdown-Nachbearbeiter für die Leseansicht und im CodeMirror-Plugin für
 * die Live-Vorschau. Zwei Bauanleitungen nebeneinander liefen unweigerlich
 * auseinander.
 *
 * Was auf der Karte *steht*, entscheidet `core/embedViewModel.ts`. Hier wird
 * nur gebaut.
 */

export interface KartenHandler {
  /** Springt im Bibelleser an die Stelle. */
  imLeserOeffnen: (ref: ScriptureRef) => void;
}

export function baueScriptureKarte(
  ziel: HTMLElement,
  vm: ScriptureEmbedVM,
  handler: KartenHandler,
): void {
  const karte = ziel.createDiv({ cls: "jw-scripture-embed" });

  const kopf = karte.createDiv({ cls: "jw-embed-meta" });

  const titel = kopf.createEl("a", { cls: "jw-embed-title", attr: { href: "#" } });
  setIcon(titel.createSpan(), "book-open");
  titel.createSpan({ text: vm.title });
  titel.onclick = (ereignis) => {
    ereignis.preventDefault();
    handler.imLeserOeffnen(vm.ref);
  };

  kopf.createSpan({ cls: "bsc-badge", text: vm.translation });

  const links = kopf.createDiv({ cls: "jw-embed-links" });
  externerLink(links, "jw-embed-jwl-link", "smartphone", "JW Library", vm.jwLibrary);
  externerLink(links, "jw-embed-wol-link", "globe", "wol.jw.org", vm.wol);

  const koerper = karte.createDiv({ cls: "jw-embed-body" });

  if (vm.verses.length === 0) {
    koerper.createSpan({
      cls: "jw-embed-empty",
      text: `Vers ${vm.missing.join(", ")} steht nicht in ${vm.ref.book.name} ${vm.ref.chapter}.`,
    });
    return;
  }

  for (const vers of vm.verses) {
    koerper.createSpan({ cls: "jw-embed-vnum", text: String(vers.number) });
    koerper.createSpan({ text: `${vers.text} ` });
  }

  if (vm.missing.length > 0) {
    koerper.createSpan({
      cls: "jw-embed-empty",
      text: ` (Vers ${vm.missing.join(", ")} nicht gefunden)`,
    });
  }
}

/** Die Karte für ein Kapitel, das im Vault nicht gefunden wurde. */
export function baueFehlendeKarte(
  ziel: HTMLElement,
  stelle: ScriptureRef,
  einstellungen: BibleStudySettings,
): void {
  const fehlt = ziel.createDiv({ cls: "jw-scripture-embed is-missing" });
  fehlt.createDiv({
    cls: "jw-embed-body",
    text: `${stelle.book.name} ${stelle.chapter} wurde nicht gefunden.`,
  });
  fehlt.createEl("code", {
    text: chapterPath(stelle.book, stelle.chapter, einstellungen.bibleFolder),
  });
}

/**
 * Ein Link nach draussen — JW Library oder wol.jw.org.
 *
 * Geöffnet wird über das Fenster, in dem die Karte steht, nicht über das
 * globale `window`. Obsidian lässt sich in ein eigenes Fenster ausklappen; der
 * Rest des Projekts ist darüber sorgfältig (`BibleReaderView.fenster`,
 * `contentEl.ownerDocument.defaultView`), hier stand als einziges ein
 * hartverdrahtetes `window`.
 *
 * Und der Fehlerfall wird am Rückgabewert erkannt, nicht am `catch`:
 * `window.open` wirft bei einem unbekannten Schema wie `jwlibrary://` nicht,
 * sondern liefert `null`. Der `catch` daneben war tot, und ein
 * fehlgeschlagener Sprung in die JW Library blieb stumm.
 */
function externerLink(
  eltern: HTMLElement,
  klasse: string,
  symbol: string,
  beschriftung: string,
  ziel: string,
): void {
  const link = eltern.createEl("a", { cls: klasse, attr: { href: "#" } });
  setIcon(link.createSpan(), symbol);
  link.createSpan({ text: beschriftung });
  setIcon(link.createSpan({ cls: "jw-embed-ext" }), "external-link");
  link.onclick = (ereignis) => {
    ereignis.preventDefault();
    oeffneExtern(link.ownerDocument?.defaultView ?? window, ziel);
  };
}

/**
 * Öffnet eine Adresse und sagt es, wenn nichts aufgeht.
 *
 * Das Fenster kommt von aussen: Obsidian lässt sich ausklappen, und dann
 * gehört die Karte nicht mehr zum Hauptfenster.
 */
export function oeffneExtern(fenster: Window, ziel: string): void {
  let geoeffnet: unknown = null;
  try {
    geoeffnet = fenster.open(ziel);
  } catch {
    geoeffnet = null;
  }
  // `null` heisst bei einem eigenen Schema nicht zwingend „fehlgeschlagen“ —
  // aber wenn nichts aufgeht, ist eine Meldung besser als Stille.
  if (geoeffnet === null) {
    new Notice(`Konnte nicht geöffnet werden: ${ziel}`);
  }
}
