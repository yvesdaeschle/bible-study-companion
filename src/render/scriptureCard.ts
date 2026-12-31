import { setIcon, type App } from "obsidian";
import { buildEmbedViewModel, type ScriptureEmbedVM } from "../core/embedViewModel";
import type { BibleStudySettings } from "../core/settings";
import type { ScriptureRef } from "../core/types";
import { chapterPath } from "../core/pathResolver";
import { endChapterOf } from "../core/refRange";
import { readChapter } from "../obsidian/vaultAccess";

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

interface CardHandler {
  /** Jumps to the reference in the Bible reader. */
  openInReader: (ref: ScriptureRef) => void;
}

/**
 * Reads what a card needs — the chapter, and for a passage across chapters
 * the following ones. `null` when the first chapter is not in the vault.
 *
 * One place for reading view and live preview, which used to read for
 * themselves.
 */
/** Cap on additional chapters read for a single cross-chapter scripture card. */
const MAX_EXTRA_CHAPTERS = 10;

export async function loadScriptureCard(
  app: App,
  reference: ScriptureRef,
  settings: BibleStudySettings,
): Promise<ScriptureEmbedVM | null> {
  const markdown = await readChapter(app, reference.book, reference.chapter, settings.bibleFolder);
  if (markdown === null) return null;

  const endChapter = Math.min(endChapterOf(reference), reference.chapter + MAX_EXTRA_CHAPTERS);
  const laterNumbers: number[] = [];
  for (let chapter = reference.chapter + 1; chapter <= endChapter; chapter++) {
    laterNumbers.push(chapter);
  }
  const laterContents = await Promise.all(
    laterNumbers.map((chapter) => readChapter(app, reference.book, chapter, settings.bibleFolder)),
  );
  const laterChapters = new Map<number, string | null>();
  laterNumbers.forEach((chapter, index) => {
    laterChapters.set(chapter, laterContents[index]);
  });
  return buildEmbedViewModel(reference, markdown, laterChapters);
}

export function buildScriptureCard(
  target: HTMLElement,
  vm: ScriptureEmbedVM,
  handler: CardHandler,
  options?: { inline?: boolean; blockDisplay?: boolean },
): void {
  const inline = options?.inline === true;
  const tag = inline ? "span" : "div";
  // A named group: to a screen reader the card was loose links (critique 5.10).
  const card = target.createEl(tag, {
    cls: "bsc-scripture-embed",
    attr: { role: "group", "aria-label": `Bibelstelle ${vm.title}` },
  });
  if (inline && options?.blockDisplay) card.addClass("is-block-display");

  const header = card.createEl(tag, { cls: "bsc-embed-meta" });

  const title = header.createEl("a", {
    cls: "bsc-embed-title",
    attr: {
      href: "#",
      draggable: "false",
      // Obsidian shows the aria-label as the tooltip; a `title` as well made two.
      "aria-label": `${vm.title} in der Bibel öffnen`,
    },
  });
  setIcon(title.createSpan(), "book-open");
  title.createSpan({ text: vm.title });
  title.onclick = (event) => {
    event.preventDefault();
    handler.openInReader(vm.ref);
  };
  title.addEventListener?.("auxclick", (event: MouseEvent) => {
    if (event.button === 1) event.preventDefault();
  });
  title.addEventListener?.("dragstart", (event: DragEvent) => {
    event.preventDefault();
  });

  const body = card.createEl(tag, { cls: "bsc-embed-body" });
  if (inline && options?.blockDisplay) body.addClass("is-block-display");

  renderVerses(body, vm);
}

export function renderVerses(body: HTMLElement, vm: ScriptureEmbedVM): void {
  if (vm.verses.length === 0) {
    body.createSpan({
      cls: "bsc-embed-empty",
      text: `Vers ${vm.missing.join(", ")} steht nicht in ${vm.ref.book.name} ${vm.ref.chapter}.`,
    });
  } else {
    const ranges = vm.ref.ranges && vm.ref.ranges.length > 1 ? vm.ref.ranges : null;
    const rangeIndexOf = (verseNumber: number): number =>
      ranges ? ranges.findIndex((r) => verseNumber >= r.start && verseNumber <= r.end) : -1;
    let previousChapter = vm.ref.chapter;
    let previousRangeIndex = -1;
    for (const verse of vm.verses) {
      // Where the passage enters the next chapter, the number names it: „50:1“.
      const enters = verse.chapter !== previousChapter;
      previousChapter = verse.chapter;
      const currentRangeIndex = rangeIndexOf(verse.number);
      if (!enters && previousRangeIndex >= 0 && currentRangeIndex > previousRangeIndex) {
        body.createSpan({ cls: "bsc-embed-rule", attr: { "aria-hidden": "true" } });
      }
      if (currentRangeIndex >= 0) previousRangeIndex = currentRangeIndex;
      body.createSpan({
        cls: enters ? "bsc-embed-vnum is-chapter-start" : "bsc-embed-vnum",
        text: enters ? `${verse.chapter}:${verse.number}` : String(verse.number),
      });
      body.createSpan({ text: `${verse.text} ` });
    }

    if (vm.missing.length > 0) {
      body.createSpan({
        cls: "bsc-embed-empty",
        text: ` (Vers ${vm.missing.join(", ")} nicht gefunden)`,
      });
    }
    if (vm.missingLater.length > 0) {
      body.createSpan({
        cls: "bsc-embed-empty",
        text: ` (${vm.missingLater.join(", ")} nicht gefunden)`,
      });
    }
  }
}

/** The card for a chapter that was not found in the vault. */
export function buildMissingCard(
  target: HTMLElement,
  reference: ScriptureRef,
  settings: BibleStudySettings,
  options?: { inline?: boolean; blockDisplay?: boolean },
): void {
  const inline = options?.inline === true;
  const tag = inline ? "span" : "div";
  const missingEl = target.createEl(tag, {
    cls: "bsc-scripture-embed is-missing",
    attr: { role: "group", "aria-label": `${reference.book.name} ${reference.chapter} nicht gefunden` },
  });
  if (inline && options?.blockDisplay) missingEl.addClass("is-block-display");
  const body = missingEl.createEl(tag, {
    cls: "bsc-embed-body",
    text: `${reference.book.name} ${reference.chapter} wurde nicht gefunden.`,
  });
  if (inline && options?.blockDisplay) body.addClass("is-block-display");
  missingEl.createEl("code", {
    text: chapterPath(reference.book, reference.chapter, settings.bibleFolder),
  });
}
