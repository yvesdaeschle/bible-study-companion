import { Notice, setIcon } from "obsidian";
import type { ScriptureEmbedVM } from "../core/embedViewModel";
import type { BibleStudySettings } from "../core/settings";
import type { ScriptureRef } from "../core/types";
import { chapterPath } from "../core/pathResolver";

/**
 * The scripture card as DOM.
 *
 * Deliberately one single place: the card is produced in two locations — in
 * the Markdown post-processor for reading view and in the CodeMirror plugin
 * for live preview. Two sets of build instructions side by side would
 * inevitably drift apart.
 *
 * What *is* on the card is decided by `core/embedViewModel.ts`. Here it is
 * only built.
 */

export interface KartenHandler {
  /** Jumps to the reference in the Bible reader. */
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

/** The card for a chapter that was not found in the vault. */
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
 * A link to the outside — JW Library or wol.jw.org.
 *
 * Opened through the window the card sits in, not through the global `window`.
 * Obsidian can be popped out into its own window; the rest of the project is
 * careful about that (`BibleReaderView.win`,
 * `contentEl.ownerDocument.defaultView`), and this was the one place with a
 * hard-wired `window`.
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
 * Opens an address through the window passed in.
 *
 * The window comes from outside: Obsidian can be popped out, and then the card
 * no longer belongs to the main window.
 *
 * Important: for custom schemes like `jwlibrary://`, and in Electron for
 * external URLs, `win.open(target)` returns `null` by default, because no DOM
 * window is opened — the handover is delegated to the operating system. A
 * return value of `null` is therefore not an error indicator; only when `open`
 * throws is an error shown.
 */
export function openExternal(win: Window, target: string): void {
  try {
    win.open(target);
  } catch {
    new Notice(`Konnte nicht geöffnet werden: ${target}`);
  }
}
