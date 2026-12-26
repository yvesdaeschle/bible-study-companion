import { App, editorLivePreviewField } from "obsidian";
import {
  Prec,
  RangeSetBuilder,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Text,
} from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin, WidgetType } from "@codemirror/view";
import type { BibleStudySettings } from "../core/settings";
import type { ScriptureRef } from "../core/types";
import {
  findScriptureEmbeds,
  strictlyTouches,
  aloneOnLine,
  cardBehindSource,
  fenceToggle,
} from "../core/embedScanner";
import { buildScriptureCard, buildMissingCard, loadScriptureCard } from "../render/scriptureCard";

const focusChanged = StateEffect.define<boolean>();

/**
 * Asks every card to be built anew — after a setting the cards read from
 * changed (the Bible folder, the language). Without it a card stayed on
 * „nicht gefunden“ until the note was reopened. The generation keeps `eq` from
 * reusing the old widget for the same source.
 */
export const embedsStale = StateEffect.define<null>();
let externalGeneration = 0;
export function nextEmbedGeneration(): void {
  externalGeneration++;
}

const editorFocused = StateField.define<boolean>({
  // Unknown until the first focus change; „unfocused“ keeps the card, which is
  // the safe side — the source appears with the first click into the editor.
  create: () => false,
  update(focused, tr) {
    for (const effect of tr.effects) if (effect.is(focusChanged)) return effect.value;
    return focused;
  },
});

const embedGeneration = StateField.define<number>({
  create: () => externalGeneration,
  update(gen, tr) {
    return tr.effects.some((effect) => effect.is(embedsStale)) ? Math.max(gen + 1, externalGeneration) : gen;
  },
});

type BlockDelimiter = "%%" | "<!--" | "$$";

function closeOf(delim: BlockDelimiter): string {
  return delim === "<!--" ? "-->" : delim;
}

function matchingBacktickClose(lineText: string, start: number, len: number): number {
  let pos = start + len;
  while (pos < lineText.length) {
    const idx = lineText.indexOf("`", pos);
    if (idx === -1) return -1;
    let end = idx;
    while (end < lineText.length && lineText[end] === "`") end++;
    if (end - idx === len) return end;
    pos = end;
  }
  return -1;
}

function hasCloserLater(doc: Text, fromPos: number, closer: string): boolean {
  if (fromPos >= doc.length) return false;
  const cursor = doc.iterRange(fromPos, doc.length);
  let tail = "";
  const overlap = closer.length - 1;
  while (!cursor.next().done) {
    const chunk = tail + cursor.value;
    if (chunk.includes(closer)) return true;
    tail = overlap > 0 ? chunk.slice(-overlap) : "";
  }
  return false;
}

function scanIgnoredSpans(
  lineText: string,
  openBlock: BlockDelimiter | null,
  canOpenMultiline: (delim: BlockDelimiter) => boolean,
): { spans: [number, number][]; openBlock: BlockDelimiter | null; skipLine: boolean } {
  const spans: [number, number][] = [];
  let i = 0;

  if (openBlock !== null) {
    const closer = closeOf(openBlock);
    const closeIdx = lineText.indexOf(closer, 0);
    if (closeIdx === -1) {
      return { spans, openBlock, skipLine: true };
    }
    spans.push([0, closeIdx + closer.length]);
    i = closeIdx + closer.length;
    openBlock = null;
  }

  while (i < lineText.length) {
    if (lineText[i] === "`") {
      let end = i;
      while (end < lineText.length && lineText[end] === "`") end++;
      const closeEnd = matchingBacktickClose(lineText, i, end - i);
      i = closeEnd !== -1 ? closeEnd : end;
      continue;
    }

    let opened: BlockDelimiter | null = null;
    if (lineText.startsWith("%%", i)) opened = "%%";
    else if (lineText.startsWith("<!--", i)) opened = "<!--";
    else if (lineText.startsWith("$$", i)) opened = "$$";

    if (opened !== null) {
      const closer = closeOf(opened);
      const closeIdx = lineText.indexOf(closer, i + opened.length);
      if (closeIdx === -1) {
        if (canOpenMultiline(opened)) {
          spans.push([i, lineText.length]);
          return { spans, openBlock: opened, skipLine: false };
        }
        // Unclosed opener with no matching closer anywhere in the document:
        // leave untouched so e.g. `# 100%%` does not swallow the note.
        i += opened.length;
        continue;
      }
      spans.push([i, closeIdx + closer.length]);
      i = closeIdx + closer.length;
      continue;
    }

    i++;
  }

  return { spans, openBlock, skipLine: false };
}

function stripQuotePrefix(lineText: string): { unquoted: string; quoteDepth: number } {
  const match = /^(?: {0,3}> ?)+/.exec(lineText);
  if (!match) return { unquoted: lineText, quoteDepth: 0 };
  const quoteDepth = (match[0].match(/>/g) ?? []).length;
  return { unquoted: lineText.slice(match[0].length), quoteDepth };
}

/** 1-based closing line number of YAML frontmatter, or 0 when absent/unclosed. */
function frontmatterEndLine(doc: Text): number {
  if (doc.lines < 2) return 0;
  if (!/^\uFEFF?---[ \t]*$/.test(doc.line(1).text)) return 0;
  for (let n = 2; n <= doc.lines; n++) {
    if (/^---[ \t]*$/.test(doc.line(n).text)) return n;
  }
  return 0;
}

interface ParsedEmbed {
  ref: ScriptureRef;
  target: string;
  from: number;
  to: number;
  lineStart: number;
  lineEnd: number;
  lineText: string;
  hitFrom: number;
  hitTo: number;
  asBlock: boolean;
  inBlockquote: boolean;
  isLastLine: boolean;
}

const destroyedWidgets = new WeakSet<HTMLElement>();

export function createLivePreviewEmbeds(
  app: App,
  settings: () => BibleStudySettings,
  openInReader: (ref: ScriptureRef) => void,
): Extension {
  class ScriptureWidget extends WidgetType {
    constructor(
      private readonly ref: ScriptureRef,
      private readonly source: string,
      /** Is the embed alone on its line? */
      private readonly asBlock: boolean,
      /** Is the embed the sole content inside a blockquote/callout line? */
      private readonly inBlockquote = false,
      private readonly built = externalGeneration,
    ) {
      super();
    }

    override eq(other: ScriptureWidget): boolean {
      return (
        other.source === this.source &&
        other.asBlock === this.asBlock &&
        other.inBlockquote === this.inBlockquote &&
        other.built === this.built
      );
    }

    override get estimatedHeight(): number {
      return this.asBlock ? 88 : -1;
    }

    override toDOM(view?: EditorView): HTMLElement {
      const doc = view?.dom?.ownerDocument ?? (typeof activeDocument !== "undefined" ? activeDocument : undefined);
      let wrapper: HTMLElement;
      if (doc && typeof doc.createElement === "function") {
        wrapper = doc.createElement(this.asBlock ? "div" : "span");
        wrapper.className = this.asBlock ? "bsc-embed-host cm-embed-block" : "bsc-embed-host is-inline";
      } else {
        wrapper = this.asBlock
          ? createDiv({ cls: "bsc-embed-host cm-embed-block" })
          : createSpan({ cls: "bsc-embed-host is-inline" });
      }
      if (!this.asBlock && this.inBlockquote) wrapper.addClass("is-block-display");
      void this.fill(wrapper);
      return wrapper;
    }

    override destroy(dom: HTMLElement): void {
      destroyedWidgets.add(dom);
    }

    private async fill(wrapper: HTMLElement): Promise<void> {
      const config = settings();
      const cardOptions = this.asBlock ? undefined : { inline: true, blockDisplay: this.inBlockquote };
      let card;
      try {
        card = await loadScriptureCard(app, this.ref, config);
      } catch (error) {
        console.warn("[Bible Study Companion] Could not load scripture embed:", error);
        if (destroyedWidgets.has(wrapper)) return;
        wrapper.empty();
        buildMissingCard(wrapper, this.ref, config, cardOptions);
        return;
      }
      if (destroyedWidgets.has(wrapper)) return;
      wrapper.empty();

      if (card === null) {
        buildMissingCard(wrapper, this.ref, config, cardOptions);
        return;
      }
      buildScriptureCard(wrapper, card, { openInReader }, cardOptions);
    }

    /** Clicks belong to the card, not the editor. */
    override ignoreEvent(): boolean {
      return true;
    }
  }

  function parseDocEmbeds(state: EditorState): readonly ParsedEmbed[] {
    if (!state.field(editorLivePreviewField, false)) return [];

    const doc = state.doc;
    const fmEnd = frontmatterEndLine(doc);
    const embeds: ParsedEmbed[] = [];
    let lineNum = 0;
    let lineStart = 0;
    let fence: string | null = null;
    let fenceQuoteDepth = 0;
    let openBlock: BlockDelimiter | null = null;
    let prevBlank = true;
    let inIndentedCode = false;

    for (const lineText of doc.iterLines()) {
      lineNum++;
      const lineEnd = lineStart + lineText.length;
      const nextLineStart = lineEnd + 1;

      if (lineNum <= fmEnd) {
        lineStart = nextLineStart;
        prevBlank = true;
        inIndentedCode = false;
        continue;
      }

      const { unquoted, quoteDepth } = stripQuotePrefix(lineText);
      if (fence !== null && quoteDepth < fenceQuoteDepth) {
        fence = null;
        fenceQuoteDepth = 0;
      }
      const fenceBefore = fence;
      if (openBlock === null) {
        const nextFence = fenceToggle(unquoted, fence);
        if (fenceBefore === null && nextFence !== null) fenceQuoteDepth = quoteDepth;
        if (fenceBefore !== null && nextFence === null) fenceQuoteDepth = 0;
        fence = nextFence;
      }
      if (fenceBefore !== null || fence !== null) {
        lineStart = nextLineStart;
        prevBlank = false;
        inIndentedCode = false;
        continue;
      }

      const isBlank = lineText.trim() === "";
      if (openBlock === null) {
        const startsIndented = /^(?: {4}|\t)/.test(lineText);
        const isListItem = /^[ \t]*(?:[-*+] |\d+[.)] )/.test(lineText);
        if (startsIndented && !isListItem && (prevBlank || inIndentedCode)) {
          inIndentedCode = true;
          prevBlank = false;
          lineStart = nextLineStart;
          continue;
        }
        inIndentedCode = false;
      }

      const scanned = scanIgnoredSpans(lineText, openBlock, (delim) =>
        hasCloserLater(doc, nextLineStart, closeOf(delim)),
      );
      openBlock = scanned.openBlock;
      prevBlank = isBlank;

      if (scanned.skipLine || !lineText.includes("![[")) {
        lineStart = nextLineStart;
        continue;
      }

      const isLastLine = lineEnd === doc.length;
      for (const hit of findScriptureEmbeds(lineText)) {
        if (scanned.spans.some(([a, b]) => hit.from < b && hit.to > a)) continue;
        const inBlockquote =
          quoteDepth > 0 && unquoted.trim() === lineText.slice(hit.from, hit.to).trim();
        embeds.push({
          ref: hit.ref,
          target: hit.target,
          from: lineStart + hit.from,
          to: lineStart + hit.to,
          lineStart,
          lineEnd,
          lineText,
          hitFrom: hit.from,
          hitTo: hit.to,
          asBlock: aloneOnLine(lineText, hit),
          inBlockquote,
          isLastLine,
        });
      }

      lineStart = nextLineStart;
    }

    return embeds;
  }

  const parsedEmbeds = StateField.define<readonly ParsedEmbed[]>({
    create: (state) => parseDocEmbeds(state),
    update(previous, tr) {
      const modeChanged =
        tr.state.field(editorLivePreviewField, false) !==
        tr.startState.field(editorLivePreviewField, false);
      const stale = tr.effects.some((effect) => effect.is(embedsStale));
      if (!tr.docChanged && !modeChanged && !stale) return previous;
      return parseDocEmbeds(tr.state);
    },
  });

  function buildDecorations(state: EditorState): DecorationSet {
    const builder = new RangeSetBuilder<Decoration>();
    const embeds = state.field(parsedEmbeds, false) ?? [];
    if (embeds.length === 0) return builder.finish();

    const selections = state.selection.ranges;
    const focused = state.field(editorFocused, false) ?? false;
    const built = state.field(embedGeneration, false) ?? externalGeneration;

    for (const embed of embeds) {
      if (focused && strictlyTouches(embed.from, embed.to, selections)) {
        const spot = cardBehindSource(
          embed.lineText,
          { ref: embed.ref, from: embed.hitFrom, to: embed.hitTo, target: embed.target },
          embed.isLastLine,
        );
        if (spot) {
          builder.add(
            embed.lineStart + spot.from,
            embed.lineStart + spot.to,
            Decoration.replace({
              widget: new ScriptureWidget(embed.ref, embed.target, spot.block, embed.inBlockquote && !spot.block, built),
              block: spot.block,
              inclusiveStart: true,
            }),
          );
        }
        continue;
      }

      builder.add(
        embed.asBlock ? embed.lineStart : embed.from,
        embed.asBlock ? embed.lineEnd : embed.to,
        Decoration.replace({
          widget: new ScriptureWidget(embed.ref, embed.target, embed.asBlock, embed.inBlockquote && !embed.asBlock, built),
          block: embed.asBlock,
        }),
      );
    }

    return builder.finish();
  }

  const cards = Prec.highest(StateField.define<DecorationSet>({
    create: (state) => buildDecorations(state),
    update(previous, tr) {
      const modeChanged =
        tr.state.field(editorLivePreviewField, false) !==
        tr.startState.field(editorLivePreviewField, false);
      const effectChange = tr.effects.some((effect) => effect.is(focusChanged) || effect.is(embedsStale));
      const selectionChanged = !tr.startState.selection.eq(tr.state.selection);

      if (!tr.docChanged && !modeChanged && !effectChange && !selectionChanged) {
        return previous;
      }

      // Fast path: when there are no scripture embeds in the note, cursor/focus
      // movements cost O(1) without touching decorations.
      const embeds = tr.state.field(parsedEmbeds, false) ?? [];
      if (embeds.length === 0 && previous.size === 0) {
        return previous;
      }

      return buildDecorations(tr.state);
    },
    provide: (field) => EditorView.decorations.from(field),
  }));

  // Sync the initial focus state from `view.hasFocus` when an editor mounts already focused.
  const syncInitialFocus = ViewPlugin.fromClass(
    class {
      private destroyed = false;

      constructor(view: EditorView) {
        if (view.hasFocus && view.state.field(editorFocused, false) === false) {
          queueMicrotask(() => {
            if (
              !this.destroyed &&
              view.dom.isConnected &&
              view.hasFocus &&
              view.state.field(editorFocused, false) === false
            ) {
              view.dispatch({ effects: focusChanged.of(true) });
            }
          });
        }
      }

      destroy(): void {
        this.destroyed = true;
      }
    },
  );

  return [
    editorFocused,
    embedGeneration,
    parsedEmbeds,
    EditorView.focusChangeEffect.of((_state, focusing) => focusChanged.of(focusing)),
    syncInitialFocus,
    cards,
  ];
}
