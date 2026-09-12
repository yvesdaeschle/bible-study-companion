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
 * nur built.
 */

export interface KartenHandler {
  /** Springt im Bibelleser an die Stelle. */
  openInReader: (ref: ScriptureRef) => void;
}

export function buildScriptureCard(
  target: HTMLElement,
  vm: ScriptureEmbedVM,
  handler: KartenHandler,
): void {
  const card = target.createDiv({ cls: "jw-scripture-embed" });

  const header = card.createDiv({ cls: "jw-embed-meta" });

  const title = header.createEl("a", { cls: "jw-embed-title", attr: { href: "#" } });
  setIcon(title.createSpan(), "book-open");
  title.createSpan({ text: vm.title });
  title.onclick = (event) => {
    event.preventDefault();
    handler.openInReader(vm.ref);
  };

  header.createSpan({ cls: "bsc-badge", text: vm.translation });

  const left = header.createDiv({ cls: "jw-embed-links" });
  externerIconLink(left, "jw-embed-jwl-link", "smartphone", "In JW Library öffnen", vm.jwLibrary);
  externerIconLink(left, "jw-embed-wol-link", "globe", "Auf wol.jw.org lesen", vm.wol);

  const body = card.createDiv({ cls: "jw-embed-body" });

  if (vm.verses.length === 0) {
    body.createSpan({
      cls: "jw-embed-empty",
      text: `Vers ${vm.missing.join(", ")} steht nicht in ${vm.ref.book.name} ${vm.ref.chapter}.`,
    });
    return;
  }

  for (const verse of vm.verses) {
    body.createSpan({ cls: "jw-embed-vnum", text: String(verse.number) });
    body.createSpan({ text: `${verse.text} ` });
  }

  if (vm.missing.length > 0) {
    body.createSpan({
      cls: "jw-embed-empty",
      text: ` (Vers ${vm.missing.join(", ")} nicht gefunden)`,
    });
  }
}

/** Die Karte für ein Chapter, das im Vault nicht found wurde. */
export function buildMissingCard(
  target: HTMLElement,
  reference: ScriptureRef,
  settings: BibleStudySettings,
): void {
  const missing2 = target.createDiv({ cls: "jw-scripture-embed is-missing" });
  missing2.createDiv({
    cls: "jw-embed-body",
    text: `${reference.book.name} ${reference.chapter} wurde nicht gefunden.`,
  });
  missing2.createEl("code", {
    text: chapterPath(reference.book, reference.chapter, settings.bibleFolder),
  });
}

/**
 * Ein Link nach draussen — JW Library oder wol.jw.org.
 *
 * Geöffnet wird über das Fenster, in dem die Karte steht, nicht über das
 * globale `window`. Obsidian lässt sich in ein eigenes Fenster ausklappen; der
 * Rest des Projekts ist darüber sorgfältig (`BibleReaderView.win`,
 * `contentEl.ownerDocument.defaultView`), hier stand als einziges ein
 * hartverdrahtetes `window`.
 */
function externerIconLink(
  parent: HTMLElement,
  klass: string,
  symbol: string,
  title: string,
  target: string,
): void {
  const link = parent.createEl("a", {
    cls: `jw-embed-icon-link ${klass}`,
    attr: {
      href: "#",
      "aria-label": title,
      title: title,
    },
  });
  setIcon(link, symbol);
  link.onclick = (event) => {
    event.preventDefault();
    openExternal(link.ownerDocument?.defaultView ?? window, target);
  };
}

/**
 * Öffnet eine Adresse über das übergebene Fenster.
 *
 * Das Fenster kommt from aussen: Obsidian lässt sich ausklappen, und dann
 * gehört die Karte nicht mehr zum Hauptfenster.
 *
 * Wichtig: `win.open(target)` liefert bei benutzerdefinierten Schemas wie
 * `jwlibrary://` sowie in Electron für externe URLs standardmäßig `null` zurück,
 * weil kein DOM-Fenster geöffnet, sondern die Übergabe an das Betriebssystem
 * delegiert wird. Ein Rückgabewert from `null` ist daher kein Fehlerindikator;
 * nur wenn `open` eine Ausnahme wirft, wird ein Fehlerhinweis displayed.
 */
export function openExternal(win: Window, target: string): void {
  try {
    win.open(target);
  } catch {
    new Notice(`Konnte nicht geöffnet werden: ${target}`);
  }
}
