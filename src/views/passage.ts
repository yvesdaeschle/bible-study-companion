import type { Stanza } from "../core/chapterParser";
import { joinVerseRuns, selectionText, type VerseRun } from "../core/selectionText";

/**
 * Verse text as the reader draws it — flowing text with the stanza headings of
 * the acrostic psalms — for every place that shows a passage: the reader's
 * chapter and the excerpts in „Bibelstellen in Notiz“. One builder, so the two
 * cannot drift apart again.
 *
 * What a verse *is* on screen — its wrapper, its number, what a click does —
 * stays with the caller (`PassageHooks.verse`); this file draws what is inside.
 */

export interface PassageVerse {
  number: number;
  plainText: string;
  stanzas: Stanza[];
}

interface PassageHooks {
  /** Builds the element of one verse (with its number) and returns it. */
  verse(container: HTMLElement, verse: PassageVerse): HTMLElement;
}

/** Draws verses as one flowing run, each verse's words inside the element `hooks.verse` builds. */
export function drawPassage(container: HTMLElement, verses: PassageVerse[], hooks: PassageHooks): void {
  for (const verse of verses) {
    // A stanza heading before the verse stands on its own line above it, outside
    // the verse: it is no part of what a click, a hover or a selection means.
    for (const stanza of verse.stanzas) if (stanza.at === 0) drawStanza(container, stanza.text, "div");
    drawVerseBody(hooks.verse(container, verse), verse);
  }
}

/**
 * The words of a verse, and the stanza headings that stand inside it (Psalms
 * 111 and 112) at their place.
 */
function drawVerseBody(wrap: HTMLElement, verse: PassageVerse): void {
  // Keep WebKit from breaking between the inline-block verse button and its first word.
  // A direct U+2060 text node outside `.bsc-verse-text` keeps the DOM structure intact
  // and stays out of multi-verse selections (selectionText strips it for single-verse copies).
  const doc = wrap.ownerDocument;
  if (typeof doc?.createTextNode === "function" && typeof wrap.appendChild === "function") {
    wrap.appendChild(doc.createTextNode("\u2060"));
  }
  let at = 0;
  for (const stanza of verse.stanzas) {
    if (stanza.at <= at || stanza.at >= verse.plainText.length) continue;
    wrap.createSpan({ cls: "bsc-verse-text", text: verse.plainText.slice(at, stanza.at) });
    drawStanza(wrap, stanza.text, "span");
    at = stanza.at;
  }
  wrap.createSpan({ cls: "bsc-verse-text", text: verse.plainText.slice(at) });
}

/**
 * A stanza heading — „ב (Bet)“ — centred on a line of its own, small and in
 * italics, as the JW Library sets it. The letter is drawn by CSS from
 * `data-stanza`, not written as text: a selection or a copied quote holds the
 * verse's words only.
 */
function drawStanza(parent: HTMLElement, text: string, tag: "div" | "span"): void {
  parent.createEl(tag, { cls: "bsc-stanza", attr: { "data-stanza": text, role: "heading", "aria-level": "2", "aria-label": text } });
}

/**
 * The verse text a range covers, run by run — only the words in
 * `.bsc-verse-text`, so verse numbers, stanza headings and signs stay out.
 * For a selection over several verses; `joinVerseRuns` makes one quote of it.
 */
function selectedVerseRuns(range: Range, root: HTMLElement): VerseRun[] {
  const doc = root.ownerDocument;
  if (typeof doc?.createTreeWalker !== "function") return [];
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const runs: VerseRun[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!range.intersectsNode(node)) continue;
    const parent = node.parentElement;
    if (!parent?.closest(".bsc-verse-text")) continue;
    const verse = Number(parent.closest<HTMLElement>(".bsc-verse")?.dataset.verse);
    if (!Number.isFinite(verse)) continue;
    let text = node.textContent ?? "";
    if (node === range.endContainer) text = text.slice(0, range.endOffset);
    if (node === range.startContainer) text = text.slice(range.startOffset);
    if (text) runs.push({ verse, text });
  }
  return runs;
}

/**
 * What a selection hands on as a quote. Inside one verse its plain string; over
 * several verses only the verse words (`selectedVerseRuns`), as the plain
 * string would carry the verse numbers along.
 */
export function selectionQuote(selection: Selection, severalVerses: boolean, root: HTMLElement): string {
  if (severalVerses && selection.rangeCount > 0) {
    const runs = selectedVerseRuns(selection.getRangeAt(0), root);
    if (runs.length) return joinVerseRuns(runs);
  }
  return selectionText(selection.toString());
}
